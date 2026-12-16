package dev.ritmo.agenda;
import dev.ritmo.identity.Identity;
import dev.ritmo.shared.Database.TenantTransactions;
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
    /** Q181: the connection without secrets. A disconnected connection reaches devices through the feed only. */
    public List<Entity> projections(String user) {
        return db.rows("select "+PROJECTION+" from calendar_accounts where user_id=?::uuid and deleted_at is null",user).stream().map(v->new Entity("calendarAccount",v)).toList();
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
        GoogleCalendar.Tokens tokens;String email;
        try {
            tokens=google.exchange(code,states.verifier(claims.nonce()));
            // REQ-AGD-002: without read access to the calendar the connection is useless; it is undone at Google.
            if(!tokens.scopes().contains(HttpGoogleCalendar.SCOPE)) {revokeQuietly(tokens.refreshToken());throw new HttpFailure(400,"invalid_request");}
            email=google.primaryCalendarId(tokens.accessToken());
        } catch(GoogleCalendar.Failure failure) {throw failure.rejected?new HttpFailure(400,"invalid_request"):new HttpFailure(503,"temporarily_unavailable");}
        var replaced=new ArrayList<String>();
        transactions.run(user,()->{
            events.publishEvent(new AgendaChange(user,revision->{
                var entities=new ArrayList<Entity>();
                var live=live(user);
                String sealed=HexFormat.of().formatHex(cipher.seal(user,tokens.refreshToken()));
                String scopes="{"+String.join(",",tokens.scopes())+"}";
                if(live.isPresent()&&live.get().path("email").asString().equals(email)) {
                    // Q335: the same Google account reconnects in place, with the fresh token.
                    db.execute("update calendar_accounts set refresh_token_ciphertext=decode(?,'hex'),scopes=?::text[],status='active',revision=?::bigint,updated_at=now() where user_id=?::uuid and id=?::uuid",
                        sealed,scopes,revision,user,live.get().path("id").asString());
                    entities.add(projection(user,live.get().path("id").asString()));
                } else {
                    // Q335: one Google account per Ritmo account. Another Google account replaces the previous one.
                    live.ifPresent(previous->{replaced.addAll(token(user,previous).stream().toList());entities.add(remove(user,previous.path("id").asString(),revision));});
                    String id=dev.ritmo.shared.Json.id();
                    db.execute("""
                        insert into calendar_accounts(user_id,id,provider,external_account_id,refresh_token_ciphertext,scopes,status,revision,created_at,updated_at)
                        values(?::uuid,?::uuid,'google',?,decode(?,'hex'),?::text[],'active',?::bigint,now(),now())
                        """,user,id,email,sealed,scopes,revision);
                    entities.add(projection(user,id));
                }
                return entities;
            }));
            return null;
        });
        replaced.forEach(this::revokeQuietly);
    }
    /** REQ-AGD-005a (Q334): forget the connection and its data here, then revoke the token at Google. Idempotent. */
    public void disconnect(String user) {
        var tokens=new ArrayList<String>();
        transactions.run(user,()->{
            events.publishEvent(new AgendaChange(user,revision->live(user).map(account->{
                tokens.addAll(token(user,account).stream().toList());
                return List.of(remove(user,account.path("id").asString(),revision));
            }).orElse(List.of())));
            return null;
        });
        tokens.forEach(this::revokeQuietly);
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
