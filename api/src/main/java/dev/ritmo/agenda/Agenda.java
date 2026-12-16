package dev.ritmo.agenda;
import dev.ritmo.identity.Identity;
import dev.ritmo.shared.Database.TenantTransactions;
import dev.ritmo.shared.BusinessFailure;
import dev.ritmo.shared.Entity;
import dev.ritmo.shared.HttpFailure;
import dev.ritmo.shared.Sql;
import java.time.Clock;
import java.util.ArrayList;
import java.util.Base64;
import java.util.HexFormat;
import java.util.List;
import java.util.Optional;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Service;
import tools.jackson.databind.JsonNode;

/**
 * Agenda (spec/12). Issue 01: connect and disconnect one Google account per Ritmo account (REQ-AGD-001, 005a).
 * Every query filters by user_id and runs in a tenant transaction, under RLS.
 */
@Service
public class Agenda {
    private static final Logger LOG=LoggerFactory.getLogger(Agenda.class);
    private final Sql db;private final TenantTransactions transactions;private final Identity identity;private final GoogleCalendar google;
    private final ApplicationEventPublisher events;private final Clock clock;private final TokenCipher cipher;private final OAuthState states;
    Agenda(@Qualifier("domainSql") Sql db,TenantTransactions transactions,Identity identity,GoogleCalendar google,ApplicationEventPublisher events,Clock clock,
        @Value("${ritmo.calendar.token-key:}") String tokenKey,@Value("${ritmo.signing-key}") String signingKey) {
        this.db=db;this.transactions=transactions;this.identity=identity;this.google=google;this.events=events;this.clock=clock;
        this.cipher=new TokenCipher(tokenKey);this.states=new OAuthState(Base64.getDecoder().decode(signingKey),clock);
    }
    private static final String PROJECTION="""
        jsonb_build_object('calendarAccountId',id,'provider',provider,'status',status,'email',external_account_id,'scopes',to_jsonb(scopes),
        'deletedAt',case when deleted_at is null then null else to_char(deleted_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') end,'revision',revision::text)
        """;
    private static final String CALENDAR="""
        jsonb_build_object('calendarId',id,'calendarAccountId',account_id,'name',name,'color',color,'isPrimary',is_primary,'isSelected',is_selected,
        'deletedAt',case when deleted_at is null then null else to_char(deleted_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') end,'revision',revision::text)
        """;
    /** The feed carries at most 32 entities per revision; a larger change spans several revisions of the same transaction. */
    private static final int ENVELOPE=32;
    /** Q181/Q143: the live connection and its calendars, without secrets. Removed ones reach devices through the feed only. */
    public List<Entity> projections(String user) {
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
        var replaced=new ArrayList<String>();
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
            } else {
                // Q335: one Google account per Ritmo account. Another Google account replaces the previous one.
                live.ifPresent(previous->{replaced.addAll(token(user,previous).stream().toList());removeConnection(user,previous.path("id").asString());});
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
        replaced.forEach(this::revokeQuietly);
    }
    /** REQ-AGD-005a (Q334): forget the connection and its data here, then revoke the token at Google. Idempotent. */
    public void disconnect(String user) {
        var tokens=new ArrayList<String>();
        transactions.run(user,()->{
            lock(user);
            live(user).ifPresent(account->{tokens.addAll(token(user,account).stream().toList());removeConnection(user,account.path("id").asString());});
            return null;
        });
        tokens.forEach(this::revokeQuietly);
    }
    private void change(String user,java.util.function.Function<String,List<Entity>> apply) {events.publishEvent(new AgendaChange(user,apply));}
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
        var steps=new ArrayList<java.util.function.Function<String,Entity>>();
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
        known.forEach((external,row)->{if(!seen.contains(external)) steps.add(revision->removeCalendar(user,row.path("id").asString(),revision));});
        apply(user,steps);
    }
    private void apply(String user,List<java.util.function.Function<String,Entity>> steps) {
        for(int offset=0;offset<steps.size();offset+=ENVELOPE) {
            var chunk=steps.subList(offset,Math.min(offset+ENVELOPE,steps.size()));
            change(user,revision->chunk.stream().map(step->step.apply(revision)).toList());
        }
    }
    /** Q334: the calendars go first, then the connection, each within the envelope limit. */
    private void removeConnection(String user,String accountId) {
        var steps=new ArrayList<java.util.function.Function<String,Entity>>();
        db.rows("select to_jsonb(id) from calendars where user_id=?::uuid and account_id=?::uuid and deleted_at is null",user,accountId)
            .forEach(id->steps.add(revision->removeCalendar(user,id.asString(),revision)));
        apply(user,steps);
        change(user,revision->List.of(remove(user,accountId,revision)));
    }
    private Entity removeCalendar(String user,String id,String revision) {
        db.execute("update calendars set deleted_at=now(),revision=?::bigint where user_id=?::uuid and id=?::uuid",revision,user,id);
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
        try {return Optional.of(cipher.open(user,HexFormat.of().parseHex(account.path("token").asString())).token());}
        catch(IllegalStateException e) {LOG.warn("calendar token of a removed connection could not be opened: {}",e.getMessage());return Optional.empty();}
    }
    private Entity remove(String user,String id,String revision) {
        db.execute("""
            update calendar_accounts set refresh_token_ciphertext=null,sync_token=null,watch_channel_id=null,watch_channel_token_hash=null,watch_expires_at=null,
            deleted_at=now(),updated_at=now(),revision=?::bigint where user_id=?::uuid and id=?::uuid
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
}
