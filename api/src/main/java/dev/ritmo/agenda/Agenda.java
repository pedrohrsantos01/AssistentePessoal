package dev.ritmo.agenda;
import dev.ritmo.identity.AccountDeleted;
import dev.ritmo.identity.Identity;
import dev.ritmo.shared.Database.TenantTransactions;
import dev.ritmo.shared.BusinessFailure;
import dev.ritmo.shared.Entity;
import dev.ritmo.shared.HttpFailure;
import dev.ritmo.shared.SecretCipher;
import dev.ritmo.shared.Sql;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Base64;
import java.util.HexFormat;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.function.Function;
import java.util.regex.Pattern;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.context.event.EventListener;
import org.springframework.beans.factory.DisposableBean;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import tools.jackson.databind.JsonNode;

/**
 * Agenda (spec/12): one Google account per Ritmo account (REQ-AGD-001, 005a), its calendars and the person's selection
 * (REQ-AGD-006/007) and the event cache of the selected calendars (REQ-AGD-003, 017). Google is read outside any
 * database transaction; every query filters by user_id and runs in a tenant transaction, under RLS.
 */
@Service
public class Agenda implements DisposableBean {
    private static final Logger LOG=LoggerFactory.getLogger(Agenda.class);
    private final Sql db;private final TenantTransactions transactions;private final Identity identity;private final GoogleCalendar google;
    private final ApplicationEventPublisher events;private final Clock clock;private final SecretCipher cipher;private final OAuthState states;
    /** REQ-AGD-004a: the public HTTPS address of the notifications route; empty (the default) keeps channels off. */
    private final String webhook;
    Agenda(@Qualifier("domainSql") Sql db,TenantTransactions transactions,Identity identity,GoogleCalendar google,ApplicationEventPublisher events,Clock clock,
        @Value("${ritmo.calendar.token-key:}") String tokenKey,@Value("${ritmo.signing-key}") String signingKey,
        @Value("${ritmo.agenda.webhook-url:}") String webhook) {
        this.db=db;this.transactions=transactions;this.identity=identity;this.google=google;this.events=events;this.clock=clock;
        this.cipher=new SecretCipher("calendar_token",tokenKey);this.states=new OAuthState(Base64.getDecoder().decode(signingKey),clock);
        // Google posts only to HTTPS with a valid certificate; any other address would fail every channel.
        this.webhook=webhook.strip();
        if(!this.webhook.isEmpty()&&!this.webhook.startsWith("https://")) throw new IllegalStateException("ritmo.agenda.webhook-url must be an https address");
    }
    private static final String PROJECTION="""
        jsonb_build_object('calendarAccountId',id,'provider',provider,'status',status,'email',external_account_id,'scopes',to_jsonb(scopes),
        'deletedAt',case when deleted_at is null then null else to_char(deleted_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') end,'revision',revision::text)
        """;
    private static final String CALENDAR="""
        jsonb_build_object('calendarId',id,'calendarAccountId',account_id,'name',name,'color',color,'isPrimary',is_primary,'isSelected',is_selected,
        'deletedAt',case when deleted_at is null then null else to_char(deleted_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') end,'revision',revision::text)
        """;
    private static String instant(String column) {
        return "case when "+column+" is null then null else to_char("+column+" at time zone 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"') end";
    }
    /** Timed events carry instants, all-day events civil dates (end exclusive); the Google ids stay on the server. */
    private static final String EVENT="jsonb_build_object('calendarEventId',id,'calendarId',calendar_id,'title',title,'description',description,"+
        "'location',location,'allDay',is_all_day,'startsAt',case when is_all_day then null else "+instant("starts_at")+" end,"+
        "'endsAt',case when is_all_day then null else "+instant("ends_at")+" end,"+
        "'startDate',case when is_all_day then to_char(starts_at at time zone 'UTC','YYYY-MM-DD') end,"+
        "'endDate',case when is_all_day then to_char(ends_at at time zone 'UTC','YYYY-MM-DD') end,"+
        "'timeZone',timezone,'status',status,'cancelledAt',"+instant("cancelled_at")+",'origin',origin,'syncStatus',sync_status,"+
        "'deletedAt',"+instant("deleted_at")+",'revision',revision::text)";
    /** What Google decides about an event, compared to tell a change from a repetition. */
    private static final String CONTENT="""
        jsonb_build_object('title',title,'description',description,'location',location,'starts',floor(extract(epoch from starts_at))::bigint::text,
        'ends',floor(extract(epoch from ends_at))::bigint::text,'allDay',is_all_day,'timeZone',timezone,'status',status,'recurring',recurring_event_id)
        """;
    /** The feed carries at most 32 entities per revision; a larger change spans several revisions of the same transaction. */
    private static final int ENVELOPE=32;
    /** REQ-AGD-017a (Q143): devices hold events from 30 days back to 90 ahead; a day more covers any device time zone. */
    private static final Duration BEHIND=Duration.ofDays(30),AHEAD=Duration.ofDays(91),HOUR=Duration.ofHours(1);
    /** Ended events leave the server cache after 60 days; removals, after the 90 days of the feed retention (Q49). */
    private static final Duration KEEP_ENDED=Duration.ofDays(60),KEEP_REMOVED=Duration.ofDays(90);
    /**
     * Q181/Q143: the live connection, its calendars and the events in the window that entered the feed, without secrets.
     * Removed ones reach devices through the feed only.
     */
    public List<Entity> projections(String user) {
        var all=new ArrayList<Entity>(selection(user));
        db.rows("select "+EVENT+" from calendar_events where user_id=?::uuid and deleted_at is null and revision is not null and coalesce(ends_at,starts_at+interval '1 hour')>?::timestamptz",
            user,clock.instant().minus(BEHIND).toString()).forEach(v->all.add(new Entity("calendarEvent",v)));
        return all;
    }
    /** The connection and its calendars: what a calendar.select can change. */
    public List<Entity> selection(String user) {
        var all=new ArrayList<Entity>();
        db.rows("select "+PROJECTION+" from calendar_accounts where user_id=?::uuid and deleted_at is null",user).forEach(v->all.add(new Entity("calendarAccount",v)));
        db.rows("select "+CALENDAR+" from calendars where user_id=?::uuid and deleted_at is null",user).forEach(v->all.add(new Entity("calendar",v)));
        return all;
    }
    public static boolean handles(String command) {return command.equals("calendar.select");}
    /**
     * REQ-AGD-006 (Q143): select or unselect a calendar, LWW by acceptance order. A calendar removed meanwhile keeps
     * its removal (deletion wins) and the intent is accepted without effect; a calendar of no connection of this account is refused.
     */
    public void execute(String user,JsonNode operation,String revision) {
        var command=operation.path("command");
        var rows=db.rows("select jsonb_build_object('deleted',deleted_at is not null) from calendars where user_id=?::uuid and id=?::uuid for update",user,command.path("calendarId").asString());
        if(rows.isEmpty()) throw new BusinessFailure("resource_inaccessible");
        if(rows.getFirst().path("deleted").asBoolean()) return;
        db.execute("update calendars set is_selected=?::boolean,revision=?::bigint where user_id=?::uuid and id=?::uuid",
            Boolean.toString(command.path("selected").asBoolean()),revision,user,command.path("calendarId").asString());
        // A newly selected calendar brings its events now rather than at the next 15-minute cycle. Unselected ones keep
        // theirs, hidden by the app, and resume incrementally if selected again.
        if(command.path("selected").asBoolean()) TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
            @Override public void afterCommit() {requestRefresh(user);}
        });
    }
    private void requireAvailable() {
        if(!google.configured()||!cipher.available()) throw new HttpFailure(503,"temporarily_unavailable");
    }
    /** REQ-AGD-001a: the Google consent address for this session; the state binds the answer to it. */
    public String connect(String user,String session) {
        requireAvailable();
        if(!identity.sessionActive(user,session)) throw new HttpFailure(401,"session_invalid");
        String state=states.issue(user,session);
        return google.authorizationUrl(state,OAuthState.challenge(states.verifier(states.open(state).nonce())));
    }
    /** The callback only forwards a well-signed, unexpired state to the app; binding to the session is checked on completion. */
    public void checkCallback(String state) {states.open(state);}
    /**
     * REQ-AGD-001a: the app that started the connection completes it with its own session. A state of another account or
     * session is refused, so a consent link opened by someone else never connects their calendar to this account.
     */
    public void complete(String user,String session,String code,String state) {
        requireAvailable();
        var claims=states.open(state);
        if(!claims.user().equals(user)||!claims.session().equals(session)) throw new HttpFailure(400,"invalid_request");
        if(!identity.sessionActive(user,session)) throw new HttpFailure(401,"session_invalid");
        GoogleCalendar.Tokens tokens;List<GoogleCalendar.CalendarEntry> calendars;
        try {
            tokens=google.exchange(code,states.verifier(claims.nonce()));
            // REQ-AGD-002: without read access to the calendar the connection is useless; it is undone at Google.
            if(!tokens.scopes().contains(HttpGoogleCalendar.SCOPE)) {revokeQuietly(tokens.refreshToken());throw new HttpFailure(400,"invalid_request");}
            calendars=google.calendars(tokens.accessToken());
        } catch(GoogleCalendar.Failure failure) {throw failure.rejected?new HttpFailure(400,"invalid_request"):new HttpFailure(503,"temporarily_unavailable");}
        // The id of the primary calendar is the e-mail of the Google account (the "e-mail exibido" of Q181).
        String email=calendars.stream().filter(GoogleCalendar.CalendarEntry::primary).map(GoogleCalendar.CalendarEntry::id).findFirst()
            .orElseThrow(()->new HttpFailure(503,"temporarily_unavailable"));
        if(email.length()>254) throw new HttpFailure(503,"temporarily_unavailable");
        var replaced=new ArrayList<Release>();var stale=new ArrayList<Watch>();
        transactions.run(user,()->{
            lock(user);
            var live=live(user);
            String sealed=HexFormat.of().formatHex(cipher.seal(user,tokens.refreshToken()));
            String scopes="{"+String.join(",",tokens.scopes())+"}";
            String accountId;
            if(live.isPresent()&&live.get().path("email").asString().equals(email)) {
                // Q335: the same Google account reconnects in place, with the fresh token and its selection.
                accountId=live.get().path("id").asString();
                change(user,revision->{
                    db.execute("update calendar_accounts set refresh_token_ciphertext=decode(?,'hex'),scopes=?::text[],status='active',revision=?::bigint,updated_at=now() where user_id=?::uuid and id=?::uuid",
                        sealed,scopes,revision,user,accountId);
                    return List.of(projection(user,accountId));
                });
                // The channels of the previous grant may have died with it: they are closed and the refresh opens new ones.
                stale.addAll(channels(user,accountId));
                db.execute("""
                    update calendars set watch_channel_id=null,watch_resource_id=null,watch_channel_token_hash=null,watch_expires_at=null
                    where user_id=?::uuid and account_id=?::uuid and watch_channel_id is not null
                    """,user,accountId);
            } else {
                // Q335: one Google account per Ritmo account. Another Google account replaces the previous one.
                live.ifPresent(previous->{release(user,previous).ifPresent(replaced::add);removeConnection(user,previous.path("id").asString());});
                accountId=dev.ritmo.shared.Json.id();
                change(user,revision->{
                    db.execute("""
                        insert into calendar_accounts(user_id,id,provider,external_account_id,refresh_token_ciphertext,scopes,status,revision,created_at,updated_at)
                        values(?::uuid,?::uuid,'google',?,decode(?,'hex'),?::text[],'active',?::bigint,now(),now())
                        """,user,accountId,email,sealed,scopes,revision);
                    return List.of(projection(user,accountId));
                });
            }
            reconcile(user,accountId,calendars);
            return null;
        });
        stale.forEach(channel->stopQuietly(tokens.accessToken(),channel));
        replaced.forEach(this::releaseQuietly);
        requestRefresh(user);
    }
    /**
     * REQ-AGD-005a (Q334): forget the connection and its data here, then close its channels and revoke the token at
     * Google. Idempotent.
     */
    public void disconnect(String user) {
        var released=new ArrayList<Release>();
        transactions.run(user,()->{
            lock(user);
            live(user).ifPresent(account->{release(user,account).ifPresent(released::add);removeConnection(user,account.path("id").asString());});
            return null;
        });
        released.forEach(this::releaseQuietly);
    }
    /**
     * REQ-CTA-011 (Q169): the account was deleted. The stored grant is erased now; closing its channels and revoking it
     * at Google run on the Agenda's own worker, so Google neither delays nor undoes the deletion (already committed).
     */
    @EventListener void accountDeleted(AccountDeleted deleted) {forget(deleted.accountId());}
    /**
     * Erases the live connection's refresh token and channels of a deleted account, without publishing to the feed (the
     * account no longer syncs), then releases the grant at Google in the background. Idempotent; the daily purge calls it
     * again, so a grant left behind by a failure here is still revoked before its rows go.
     */
    public void forget(String user) {
        var released=new ArrayList<Release>();
        try {
            transactions.run(user,()->{
                live(user).ifPresent(account->{
                    String accountId=account.path("id").asString();
                    release(user,account).ifPresent(released::add);
                    db.execute("""
                        update calendars set watch_channel_id=null,watch_resource_id=null,watch_channel_token_hash=null,watch_expires_at=null
                        where user_id=?::uuid and account_id=?::uuid
                        """,user,accountId);
                    db.execute("""
                        update calendar_accounts set refresh_token_ciphertext=null,sync_token=null,status='disconnected',deleted_at=now(),updated_at=now()
                        where user_id=?::uuid and id=?::uuid
                        """,user,accountId);
                });
                return null;
            });
        } catch(RuntimeException failure) {LOG.warn("agenda erase of a deleted account failed type={}",failure.getClass().getSimpleName());return;}
        for(var release:released) {
            try {
                background.execute(()->{
                    try {releaseQuietly(release);}
                    catch(RuntimeException failure) {LOG.warn("google release of a deleted account failed type={}",failure.getClass().getSimpleName());}
                });
            } catch(java.util.concurrent.RejectedExecutionException stopped) {LOG.warn("google release of a deleted account not scheduled");}
        }
    }
    /** REQ-CTA-011 (Q350): erases every Agenda row of a deleted account, inside the purge's tenant transaction. */
    public void purge(String user) {
        for(String table:List.of("calendar_events","calendars","calendar_accounts")) db.execute("delete from "+table+" where user_id=?::uuid",user);
    }
    private void change(String user,Function<String,List<Entity>> apply) {events.publishEvent(new AgendaChange(user,apply));}
    /** Takes the account lock of the feed before reading what a change depends on; consumes no revision. */
    private void lock(String user) {change(user,revision->List.of());}
    /**
     * REQ-AGD-006/007 (Q138): new calendars arrive selected only when primary, so birthdays, holidays and subscriptions start
     * unselected. Known calendars keep the person's selection; calendars gone from Google are removed.
     */
    private void reconcile(String user,String accountId,List<GoogleCalendar.CalendarEntry> calendars) {
        var known=new java.util.HashMap<String,JsonNode>();
        db.rows("select jsonb_build_object('id',id,'external',external_id,'name',name,'color',color,'primary',is_primary) from calendars where user_id=?::uuid and account_id=?::uuid and deleted_at is null",user,accountId)
            .forEach(row->known.put(row.path("external").asString(),row));
        var steps=new ArrayList<Function<String,Entity>>();
        var seen=new java.util.HashSet<String>();
        for(var calendar:calendars) {
            if(!seen.add(calendar.id())) continue;
            var row=known.get(calendar.id());
            if(row==null) steps.add(revision->{
                String id=dev.ritmo.shared.Json.id();
                db.execute("insert into calendars(user_id,id,account_id,external_id,name,color,is_primary,is_selected,revision) values(?::uuid,?::uuid,?::uuid,?,?,?,?::boolean,?::boolean,?::bigint)",
                    user,id,accountId,calendar.id(),calendar.name(),calendar.color(),Boolean.toString(calendar.primary()),Boolean.toString(calendar.primary()),revision);
                return calendarProjection(user,id);
            });
            else if(!row.path("name").asString().equals(calendar.name())||!java.util.Objects.equals(row.path("color").asString(null),calendar.color())
                ||row.path("primary").asBoolean()!=calendar.primary()) steps.add(revision->{
                db.execute("update calendars set name=?,color=?,is_primary=?::boolean,revision=?::bigint where user_id=?::uuid and id=?::uuid",
                    calendar.name(),calendar.color(),Boolean.toString(calendar.primary()),revision,user,row.path("id").asString());
                return calendarProjection(user,row.path("id").asString());
            });
        }
        known.forEach((external,row)->{if(!seen.contains(external)) steps.addAll(calendarRemoval(user,row.path("id").asString()));});
        apply(user,steps);
    }
    private void apply(String user,List<Function<String,Entity>> steps) {
        for(int offset=0;offset<steps.size();offset+=ENVELOPE) {
            var chunk=steps.subList(offset,Math.min(offset+ENVELOPE,steps.size()));
            change(user,revision->chunk.stream().map(step->step.apply(revision)).toList());
        }
    }
    /** Q334: events and calendars go first, then the connection, each within the envelope limit. */
    private void removeConnection(String user,String accountId) {
        var steps=new ArrayList<Function<String,Entity>>();
        db.rows("select to_jsonb(id) from calendars where user_id=?::uuid and account_id=?::uuid and deleted_at is null",user,accountId)
            .forEach(id->steps.addAll(calendarRemoval(user,id.asString())));
        apply(user,steps);
        change(user,revision->List.of(remove(user,accountId,revision)));
    }
    /** A calendar leaves with its events: those devices received are removed through the feed, the others silently. */
    private List<Function<String,Entity>> calendarRemoval(String user,String calendarId) {
        db.execute("delete from calendar_events where user_id=?::uuid and calendar_id=?::uuid and revision is null",user,calendarId);
        var steps=new ArrayList<Function<String,Entity>>();
        db.rows("select to_jsonb(id) from calendar_events where user_id=?::uuid and calendar_id=?::uuid and deleted_at is null",user,calendarId)
            .forEach(id->steps.add(revision->removeEvent(user,id.asString(),revision)));
        steps.add(revision->removeCalendar(user,calendarId,revision));
        return steps;
    }
    private Entity removeEvent(String user,String id,String revision) {
        db.execute("update calendar_events set deleted_at=now(),title=null,description=null,location=null,revision=?::bigint where user_id=?::uuid and id=?::uuid",revision,user,id);
        return eventProjection(user,id);
    }
    private Entity eventProjection(String user,String id) {
        return new Entity("calendarEvent",db.one("select "+EVENT+" from calendar_events where user_id=?::uuid and id=?::uuid",user,id));
    }
    private Entity removeCalendar(String user,String id,String revision) {
        // A removed calendar keeps no channel (V29). A disconnection read them before and closes them at Google after the
        // commit, with the grant; a calendar gone from Google took its channel with it.
        db.execute("""
            update calendars set deleted_at=now(),revision=?::bigint,watch_channel_id=null,watch_resource_id=null,watch_channel_token_hash=null,watch_expires_at=null
            where user_id=?::uuid and id=?::uuid
            """,revision,user,id);
        return calendarProjection(user,id);
    }
    private Entity calendarProjection(String user,String id) {
        return new Entity("calendar",db.one("select "+CALENDAR+" from calendars where user_id=?::uuid and id=?::uuid",user,id));
    }
    private Optional<JsonNode> live(String user) {
        return db.rows("select jsonb_build_object('id',id,'email',external_account_id,'token',encode(refresh_token_ciphertext,'hex')) from calendar_accounts where user_id=?::uuid and deleted_at is null for update",user)
            .stream().findFirst();
    }
    private Optional<String> token(String user,JsonNode account) {
        try {return Optional.of(cipher.open(user,HexFormat.of().parseHex(account.path("token").asString())).secret());}
        catch(IllegalStateException e) {LOG.warn("calendar token of a removed connection could not be opened: {}",e.getMessage());return Optional.empty();}
    }
    private Entity remove(String user,String id,String revision) {
        db.execute("""
            update calendar_accounts set refresh_token_ciphertext=null,sync_token=null,deleted_at=now(),updated_at=now(),revision=?::bigint
            where user_id=?::uuid and id=?::uuid
            """,revision,user,id);
        return projection(user,id);
    }
    private Entity projection(String user,String id) {
        return new Entity("calendarAccount",db.one("select "+PROJECTION+" from calendar_accounts where user_id=?::uuid and id=?::uuid",user,id));
    }
    private void revokeQuietly(String token) {
        // The token is already gone from the database; a failed revocation leaves nothing this server can still use.
        try {google.revoke(token);} catch(GoogleCalendar.Failure failure) {LOG.warn("google token revocation failed: {}",failure.getMessage());}
    }

    /** A push channel stored on a calendar, with what Google asks to stop it. Never leaves the server. */
    private record Watch(String channelId,String resourceId) {}
    /** A connection on its way out: its token and the channels to close before the revocation. */
    private record Release(String token,List<Watch> channels) {}
    private List<Watch> channels(String user,String accountId) {
        return db.rows("select jsonb_build_object('id',watch_channel_id,'resource',watch_resource_id) from calendars where user_id=?::uuid and account_id=?::uuid and watch_channel_id is not null order by id",
            user,accountId).stream().map(row->new Watch(row.path("id").asString(),row.path("resource").asString())).toList();
    }
    private Optional<Release> release(String user,JsonNode account) {
        var channels=channels(user,account.path("id").asString());
        return token(user,account).map(token->new Release(token,channels));
    }
    /** The channels are closed while the grant still works, then the grant is revoked; both are best effort. */
    private void releaseQuietly(Release release) {
        if(!release.channels().isEmpty()) {
            try {String access=google.accessToken(release.token());release.channels().forEach(channel->stopQuietly(access,channel));}
            catch(GoogleCalendar.Failure failure) {LOG.warn("agenda channels of a removed connection not closed: {}",failure.getMessage());}
        }
        revokeQuietly(release.token());
    }
    private void stopQuietly(String access,Watch channel) {
        // A channel left open expires by itself at Google; its notifications find no channel here and are refused.
        try {google.stop(access,channel.channelId(),channel.resourceId());}
        catch(GoogleCalendar.Failure failure) {LOG.warn("agenda channel not closed: {}",failure.getMessage());}
    }
    private static final SecureRandom RANDOM=new SecureRandom();
    private static final Pattern CHANNEL=Pattern.compile("[A-Za-z0-9_-]{43}");
    /** REQ-AGD-004: a channel is replaced when less than 24 hours remain. */
    private static final Duration RENEW=Duration.ofHours(24);
    /** The account id and 16 random bytes, base64url: a notification finds its account (and RLS) from the channel id alone. */
    private static String channelId(String user) {
        var id=UUID.fromString(user);byte[] nonce=new byte[16];RANDOM.nextBytes(nonce);
        var bytes=ByteBuffer.allocate(32).putLong(id.getMostSignificantBits()).putLong(id.getLeastSignificantBits()).put(nonce);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes.array());
    }
    private static String secret() {
        byte[] bytes=new byte[32];RANDOM.nextBytes(bytes);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }
    private static byte[] digest(String value) {
        try {return MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8));}
        catch(NoSuchAlgorithmException e) {throw new IllegalStateException(e);}
    }
    /**
     * REQ-AGD-004a (Q141): a notification from Google. The channel id names the account; the token must match the hash kept
     * for that channel and the resource its calendar, otherwise nothing happens and the answer is false. A change asks for
     * a refresh of the account, coalesced with one already waiting; the {@code sync} message that opens a channel changes nothing.
     */
    public boolean notified(String channelId,String secret,String resourceId,String state) {
        if(channelId==null||secret==null||resourceId==null||state==null||!CHANNEL.matcher(channelId).matches()
            ||secret.length()>256||resourceId.isEmpty()||resourceId.length()>1024) return false;
        var bytes=ByteBuffer.wrap(Base64.getUrlDecoder().decode(channelId));
        String user=new UUID(bytes.getLong(),bytes.getLong()).toString();
        var rows=transactions.run(user,()->db.rows("""
            select jsonb_build_object('hash',encode(watch_channel_token_hash,'hex'),'resource',watch_resource_id) from calendars
            where user_id=?::uuid and watch_channel_id=? and deleted_at is null
            """,user,channelId));
        if(rows.isEmpty()) return false;
        var channel=rows.getFirst();
        boolean secretMatches=MessageDigest.isEqual(digest(secret),HexFormat.of().parseHex(channel.path("hash").asString()));
        boolean resourceMatches=MessageDigest.isEqual(digest(resourceId),digest(channel.path("resource").asString()));
        if(!secretMatches||!resourceMatches) return false;
        if(!state.equals("sync")) requestRefresh(user);
        return true;
    }
    /**
     * REQ-AGD-004: each selected calendar keeps a channel, replaced by a new one when less than 24 hours remain; the
     * channel of an unselected calendar, and every channel while the webhook is off, is closed. Opening one is best effort:
     * without it the calendar stays on the 15-minute cycle, which also covers the notifications Google drops (spec/12 §8.7).
     */
    private void watch(String user,String accountId,String access) {
        var calendars=transactions.run(user,()->db.rows("""
            select jsonb_build_object('id',id,'external',external_id,'selected',is_selected,'channel',watch_channel_id,'resource',watch_resource_id,
             'due',watch_expires_at is null or watch_expires_at<?::timestamptz) from calendars
            where user_id=?::uuid and account_id=?::uuid and deleted_at is null and (is_selected or watch_channel_id is not null) order by id
            """,clock.instant().plus(RENEW).toString(),user,accountId));
        for(var calendar:calendars) {
            String id=calendar.path("id").asString(),previous=calendar.path("channel").asString(null);
            boolean wanted=!webhook.isEmpty()&&calendar.path("selected").asBoolean();
            if(wanted?!calendar.path("due").asBoolean():previous==null) continue;
            Watch opened=null;String hash=null,until=null;
            if(wanted) {
                String channelId=channelId(user),secret=secret();
                try {
                    var channel=google.watch(access,calendar.path("external").asString(),channelId,secret,webhook);
                    opened=new Watch(channelId,channel.resourceId());hash=HexFormat.of().formatHex(digest(secret));until=channel.expiresAt().toString();
                } catch(GoogleCalendar.Failure failure) {LOG.info("agenda channel not opened, the calendar stays on polling: {}",failure.getMessage());continue;}
            }
            Watch next=opened;String nextHash=hash,nextUntil=until;
            // Written only over the channel this cycle read: a refresh that got there first keeps its own.
            boolean stored=transactions.run(user,()->!db.rows("""
                update calendars set watch_channel_id=?,watch_resource_id=?,watch_channel_token_hash=decode(?,'hex'),watch_expires_at=?::timestamptz
                where user_id=?::uuid and id=?::uuid and deleted_at is null and watch_channel_id is not distinct from ? returning to_jsonb(id)
                """,next==null?null:next.channelId(),next==null?null:next.resourceId(),nextHash,nextUntil,user,id,previous).isEmpty());
            if(!stored) {if(next!=null) stopQuietly(access,next);continue;}
            if(previous!=null) stopQuietly(access,new Watch(previous,calendar.path("resource").asString()));
        }
    }

    private final ExecutorService background=Executors.newSingleThreadExecutor(Thread.ofVirtual().name("ritmo-agenda-refresh").factory());
    private final Set<String> queued=ConcurrentHashMap.newKeySet();
    /** Asks for a refresh of the account outside the request; requests for an account already waiting coalesce. */
    public void requestRefresh(String user) {
        if(!queued.add(user)) return;
        try {
            background.execute(()->{
                queued.remove(user);
                try {refresh(user);} catch(RuntimeException failure) {LOG.warn("agenda refresh failed type={}",failure.getClass().getSimpleName());}
            });
        } catch(java.util.concurrent.RejectedExecutionException stopped) {queued.remove(user);}
    }
    @Override public void destroy() {background.shutdownNow();}
    /** Waits for the refreshes already requested: the queue is a single thread, so a later no-op runs after all of them. */
    public void awaitRefreshes() {
        try {background.submit(()->{}).get(1,java.util.concurrent.TimeUnit.MINUTES);}
        catch(InterruptedException e) {Thread.currentThread().interrupt();}
        catch(java.util.concurrent.ExecutionException|java.util.concurrent.TimeoutException|java.util.concurrent.RejectedExecutionException e) {throw new IllegalStateException(e);}
    }
    /**
     * REQ-AGD-003/004 (spec/12 §8.10): one synchronization per account, on the server. Reimports the calendar list, then
     * reads each selected calendar from its sync token (a full load without one, or after a 410) and records the changes.
     * Google is read outside transactions; a change is applied only if the calendar still has the token it was read
     * from, so two refreshes of the same account never apply the same page twice.
     */
    public void refresh(String user) {
        var guard=refreshing.computeIfAbsent(user,key->new java.util.concurrent.locks.ReentrantLock());
        guard.lock();
        try {synchronize(user);} finally {guard.unlock();}
    }
    /** One refresh per account at a time in this process; the token check covers any other. */
    private final ConcurrentHashMap<String,java.util.concurrent.locks.ReentrantLock> refreshing=new ConcurrentHashMap<>();
    private void synchronize(String user) {
        if(!google.configured()||!cipher.available()) return;
        var account=transactions.run(user,()->db.rows("""
            select jsonb_build_object('id',id,'token',encode(refresh_token_ciphertext,'hex')) from calendar_accounts
            where user_id=?::uuid and deleted_at is null and status in ('active','error')
            """,user).stream().findFirst());
        if(account.isEmpty()) return;
        String accountId=account.get().path("id").asString(),sealed=account.get().path("token").asString();
        SecretCipher.Opened opened;
        try {opened=cipher.open(user,HexFormat.of().parseHex(sealed));}
        catch(IllegalStateException e) {LOG.warn("calendar token could not be opened: {}",e.getMessage());status(user,accountId,"error");return;}
        if(opened.stale()) reseal(user,accountId,sealed,opened.secret());
        String access;List<GoogleCalendar.CalendarEntry> calendars;
        // REQ-AGD-005: every cycle renews the access token. A revoked grant disconnects; anything else is retried.
        try {access=google.accessToken(opened.secret());}
        catch(GoogleCalendar.Failure failure) {
            LOG.warn("agenda access renewal failed: {}",failure.getMessage());
            status(user,accountId,failure.rejected?"disconnected":"error");
            return;
        }
        try {calendars=google.calendars(access);}
        catch(GoogleCalendar.Failure failure) {LOG.warn("agenda calendar list failed: {}",failure.getMessage());status(user,accountId,"error");return;}
        boolean alive=transactions.run(user,()->{
            lock(user);
            if(!connected(user,accountId)) return false;
            reconcile(user,accountId,calendars);
            return true;
        });
        if(!alive) return;
        var selected=transactions.run(user,()->db.rows("""
            select jsonb_build_object('id',id,'external',external_id,'token',sync_token) from calendars
            where user_id=?::uuid and account_id=?::uuid and deleted_at is null and is_selected order by id
            """,user,accountId));
        boolean failed=false;
        for(var calendar:selected) {
            String calendarId=calendar.path("id").asString(),token=calendar.path("token").asString(null);
            GoogleCalendar.EventPage page;
            try {
                try {page=google.events(access,calendar.path("external").asString(),token,clock.instant().minus(BEHIND));}
                catch(GoogleCalendar.Expired expired) {page=google.events(access,calendar.path("external").asString(),null,clock.instant().minus(BEHIND));}
            } catch(GoogleCalendar.Failure|GoogleCalendar.Expired failure) {LOG.warn("agenda calendar refresh skipped: {}",failure.getMessage());failed=true;continue;}
            var result=page;
            transactions.run(user,()->{
                lock(user);
                var current=db.rows("select jsonb_build_object('token',sync_token) from calendars where user_id=?::uuid and id=?::uuid and account_id=?::uuid and deleted_at is null and is_selected",
                    user,calendarId,accountId);
                if(current.isEmpty()||!java.util.Objects.equals(current.getFirst().path("token").asString(null),token)) return null;
                applyEvents(user,calendarId,result);
                db.execute("update calendars set sync_token=? where user_id=?::uuid and id=?::uuid",result.syncToken(),user,calendarId);
                return null;
            });
        }
        transactions.run(user,()->{lock(user);advance(user);return null;});
        watch(user,accountId,access);
        status(user,accountId,failed?"error":"active");
    }
    /**
     * REQ-AGD-005 (never silent): the state of the connection reaches devices through the feed. {@code disconnected}: Google
     * revoked the access; the person reconnects. {@code error}: Google could not be read; the next cycle tries again.
     */
    private void status(String user,String accountId,String status) {
        transactions.run(user,()->{
            lock(user);
            var current=db.rows("select to_jsonb(status) from calendar_accounts where user_id=?::uuid and id=?::uuid and deleted_at is null for update",user,accountId);
            if(current.isEmpty()||current.getFirst().asString().equals(status)||current.getFirst().asString().equals("disconnected")) return null;
            change(user,revision->{
                db.execute("update calendar_accounts set status=?,revision=?::bigint,updated_at=now() where user_id=?::uuid and id=?::uuid",status,revision,user,accountId);
                return List.of(projection(user,accountId));
            });
            return null;
        });
    }
    private boolean connected(String user,String accountId) {
        return !db.rows("select to_jsonb(id) from calendar_accounts where user_id=?::uuid and id=?::uuid and deleted_at is null",user,accountId).isEmpty();
    }
    /** REQ-AGD-001b (Q142): a token sealed by an older key is resealed with the current one on its next use. */
    private void reseal(String user,String accountId,String sealed,String token) {
        String fresh=HexFormat.of().formatHex(cipher.seal(user,token));
        transactions.run(user,()->{
            db.execute("update calendar_accounts set refresh_token_ciphertext=decode(?,'hex'),updated_at=now() where user_id=?::uuid and id=?::uuid and deleted_at is null and refresh_token_ciphertext=decode(?,'hex')",
                fresh,user,accountId,sealed);
            return null;
        });
    }
    private static boolean inWindow(GoogleCalendar.EventEntry event,Instant until,Instant since) {
        Instant end=event.endsAt()!=null?event.endsAt():event.startsAt().plus(HOUR);
        return event.startsAt().isBefore(until)&&end.isAfter(since);
    }
    private static JsonNode content(GoogleCalendar.EventEntry event) {
        return dev.ritmo.shared.Json.object().put("title",event.title()).put("description",event.description()).put("location",event.location())
            .put("starts",Long.toString(event.startsAt().getEpochSecond())).put("ends",event.endsAt()==null?null:Long.toString(event.endsAt().getEpochSecond()))
            .put("allDay",event.allDay()).put("timeZone",event.timeZone()).put("status",event.tentative()?"tentative":"confirmed").put("recurring",event.recurringEventId());
    }
    /**
     * Spec/12 §8: instances, never rules (1); a cancelled event stays, struck, and a moved one is not duplicated (2, 3);
     * a full load removes what Google no longer has (6). An event that entered the feed publishes every change; one
     * outside the window stays on the server until {@link #advance} brings it in.
     */
    private void applyEvents(String user,String calendarId,GoogleCalendar.EventPage page) {
        Instant now=clock.instant(),until=now.plus(AHEAD),since=now.minus(BEHIND);
        var known=new java.util.HashMap<String,JsonNode>();
        db.rows("select jsonb_build_object('id',id,'external',external_id,'published',revision is not null,'content',"+CONTENT+") from calendar_events where user_id=?::uuid and calendar_id=?::uuid and deleted_at is null",
            user,calendarId).forEach(row->known.put(row.path("external").asString(),row));
        var steps=new ArrayList<Function<String,Entity>>();
        var seen=new java.util.HashSet<String>();
        for(var event:page.events()) {
            if(!seen.add(event.id())) continue;
            var row=known.get(event.id());
            // Pedro (16/12/2026): an invitation the person declined is not shown; if devices had it, it leaves.
            if(event.declined()) {if(row!=null) removal(user,row,steps);continue;}
            if(event.cancelled()) {
                if(row==null||row.path("content").path("status").asString().equals("cancelled")) continue;
                String id=row.path("id").asString();
                // §8.2: a move reaches us as a cancellation here and the same event in another calendar.
                if(liveElsewhere(user,calendarId,event.id())) {removal(user,row,steps);continue;}
                write(steps,row.path("published").asBoolean(),revision->{
                    db.execute("update calendar_events set status='cancelled',cancelled_at=now(),revision=coalesce(?::bigint,revision) where user_id=?::uuid and id=?::uuid",revision,user,id);
                    return id;
                },user);
                continue;
            }
            boolean visible=inWindow(event,until,since);
            if(row==null) {
                Instant end=event.endsAt()!=null?event.endsAt():event.startsAt().plus(HOUR);
                if(!end.isAfter(since)) continue;
                String id=dev.ritmo.shared.Json.id();
                write(steps,visible,revision->{
                    db.execute("""
                        insert into calendar_events(user_id,id,calendar_id,external_id,title,description,location,starts_at,ends_at,is_all_day,timezone,status,recurring_event_id,revision)
                        values(?::uuid,?::uuid,?::uuid,?,?,?,?,?::timestamptz,?::timestamptz,?::boolean,?,?,?,?::bigint)
                        """,user,id,calendarId,event.id(),event.title(),event.description(),event.location(),event.startsAt().toString(),
                        event.endsAt()==null?null:event.endsAt().toString(),Boolean.toString(event.allDay()),event.timeZone(),event.tentative()?"tentative":"confirmed",
                        event.recurringEventId(),revision);
                    return id;
                },user);
            } else if(!row.path("content").equals(content(event))) {
                String id=row.path("id").asString();
                write(steps,visible||row.path("published").asBoolean(),revision->{
                    db.execute("""
                        update calendar_events set title=?,description=?,location=?,starts_at=?::timestamptz,ends_at=?::timestamptz,is_all_day=?::boolean,timezone=?,
                        status=?,cancelled_at=null,recurring_event_id=?,revision=coalesce(?::bigint,revision) where user_id=?::uuid and id=?::uuid
                        """,event.title(),event.description(),event.location(),event.startsAt().toString(),event.endsAt()==null?null:event.endsAt().toString(),
                        Boolean.toString(event.allDay()),event.timeZone(),event.tentative()?"tentative":"confirmed",event.recurringEventId(),revision,user,id);
                    return id;
                },user);
            } else continue;
            // §8.2: the event arrived here; its cancelled copy in the calendar it came from goes.
            db.rows("""
                select jsonb_build_object('id',id,'published',revision is not null) from calendar_events
                where user_id=?::uuid and external_id=? and calendar_id<>?::uuid and deleted_at is null and status='cancelled'
                """,user,event.id(),calendarId).forEach(twin->removal(user,twin,steps));
        }
        if(page.full()) known.forEach((external,row)->{if(!seen.contains(external)) removal(user,row,steps);});
        apply(user,steps);
    }
    private boolean liveElsewhere(String user,String calendarId,String external) {
        return !db.rows("select to_jsonb(id) from calendar_events where user_id=?::uuid and external_id=? and calendar_id<>?::uuid and deleted_at is null and status<>'cancelled'",
            user,external,calendarId).isEmpty();
    }
    /** Runs a write now, outside the feed, or as a step of it with a revision; the step publishes the event it wrote. */
    private void write(List<Function<String,Entity>> steps,boolean publish,Function<String,String> write,String user) {
        if(publish) steps.add(revision->eventProjection(user,write.apply(revision)));
        else write.apply(null);
    }
    private void removal(String user,JsonNode row,List<Function<String,Entity>> steps) {
        String id=row.path("id").asString();
        if(row.path("published").asBoolean()) steps.add(revision->removeEvent(user,id,revision));
        else db.execute("delete from calendar_events where user_id=?::uuid and id=?::uuid",user,id);
    }
    /**
     * REQ-AGD-017a: the window moves with time. Events that came within 90 days ahead enter the feed; the cache drops
     * events ended 60 days ago and removals older than the feed retention.
     */
    private void advance(String user) {
        Instant now=clock.instant();
        db.execute("""
            delete from calendar_events where user_id=?::uuid and ((deleted_at is not null and deleted_at<?::timestamptz)
             or (deleted_at is null and coalesce(ends_at,starts_at+interval '1 hour')<?::timestamptz))
            """,user,now.minus(KEEP_REMOVED).toString(),now.minus(KEEP_ENDED).toString());
        var steps=new ArrayList<Function<String,Entity>>();
        db.rows("""
            select to_jsonb(id) from calendar_events where user_id=?::uuid and deleted_at is null and revision is null
             and starts_at<?::timestamptz and coalesce(ends_at,starts_at+interval '1 hour')>?::timestamptz order by starts_at,id
            """,user,now.plus(AHEAD).toString(),now.minus(BEHIND).toString()).forEach(id->steps.add(revision->{
            db.execute("update calendar_events set revision=?::bigint where user_id=?::uuid and id=?::uuid",revision,user,id.asString());
            return eventProjection(user,id.asString());
        }));
        apply(user,steps);
    }
}
