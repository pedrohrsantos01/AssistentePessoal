package dev.ritmo.identity;
import dev.ritmo.shared.*;
import java.time.Instant;
import java.time.Duration;
import java.util.List;
import java.util.Locale;
import java.util.Base64;
import java.util.Set;
import java.security.SecureRandom;
import java.text.Normalizer;
import org.springframework.stereotype.Service;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.security.oauth2.jwt.JwtEncoder;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ObjectNode;

@Service
public class Identity {
    private final Sql identity;
    private final Sql domain;
    private final TransactionTemplate transactions;
    private final JwtEncoder encoder;
    private final RefreshProperties refreshGrace;
    private final SecureRandom random=new SecureRandom();
    public Identity(@Qualifier("identitySql") Sql identity,@Qualifier("domainSql") Sql domain,
        @Qualifier("identityTransactions") TransactionTemplate transactions,JwtEncoder encoder,RefreshProperties refreshGrace) {
        this.identity=identity;this.domain=domain;this.transactions=transactions;this.encoder=encoder;this.refreshGrace=refreshGrace;
    }
    public JsonNode register(String email,String password,String displayName,String device) {
        String key=email.strip().toLowerCase(Locale.ROOT);
        String name=Normalizer.normalize(displayName.strip(),Normalizer.Form.NFC);
        if(name.isBlank()||name.codePointCount(0,name.length())>80) throw new BusinessFailure("validation_failed");
        validatePassword(password);
        return transactions.execute(status->{
            String user=Json.id();
            try {identity.execute("""
                insert into users(id,email,email_key,password_hash,display_name,timezone,created_at,updated_at)
                values(?::uuid,?,?,?,?, 'UTC',now(),now())
                """,user,key,key,Passwords.encode(password),name);
            } catch(org.springframework.dao.DuplicateKeyException e) {throw new HttpFailure(409,"email_unavailable");}
            return session(user,device);
        });
    }
    public JsonNode login(String email,String password,String device) {
        return transactions.execute(status->{
            var rows=identity.rows("select jsonb_build_object('id',id,'hash',password_hash) from users where email_key=? and deleted_at is null for update",
                email.strip().toLowerCase(Locale.ROOT));
            String hash=rows.isEmpty()?null:rows.getFirst().path("hash").asString();
            if(!Passwords.matches(password,hash)) throw new BusinessFailure("invalid_credentials");
            String user=rows.getFirst().path("id").asString();
            if(Passwords.outdated(hash)) identity.execute("update users set password_hash=? where id=?::uuid",Passwords.encode(password),user);
            return session(user,device);
        });
    }
    public JsonNode refresh(String token) {
        JsonNode result=transactions.execute(status->{
            // Refresh and revoke serialize on the family, including parallel use of the same token.
            var families=identity.rows("""
                select jsonb_build_object('user',s.user_id,'id',s.id,'deleted',u.deleted_at is not null) from identity_sessions s
                join identity_refresh_tokens t on t.user_id=s.user_id and t.session_id=s.id
                join users u on u.id=s.user_id
                where t.token_hash=decode(?,'hex') for update of s
                """,Json.digest(token));
            if(families.isEmpty()) throw new HttpFailure(401,"session_invalid");
            var family=families.getFirst();String user=family.path("user").asString(),session=family.path("id").asString();
            // Q352: the sessions of a deleted account survive, revoked, only to tell another device the account is gone.
            if(family.path("deleted").asBoolean()) throw new HttpFailure(401,"account_deleted");
            var state=identity.one("""
                select jsonb_build_object('id',t.id,'replacement',t.replacement_id,
                'sessionActive',s.revoked_at is null and s.expires_at>clock_timestamp(),
                'revoked',t.revoked_at is not null,'used',t.used_at is not null,'live',t.expires_at>clock_timestamp(),
                'recent',t.used_at>clock_timestamp()-make_interval(secs=>?::int),
                'childUnused',coalesce(c.used_at is null and c.revoked_at is null,false))
                from identity_refresh_tokens t
                join identity_sessions s on s.user_id=t.user_id and s.id=t.session_id
                left join identity_refresh_tokens c on c.user_id=t.user_id and c.id=t.replacement_id
                where t.user_id=?::uuid and t.session_id=?::uuid and t.token_hash=decode(?,'hex')
                """,Integer.toString(refreshGrace.refreshGraceSeconds()),user,session,Json.digest(token));
            if(!state.path("sessionActive").asBoolean()||state.path("revoked").asBoolean()) throw new HttpFailure(401,"session_invalid");
            String presented=state.path("id").asString();
            if(!state.path("used").asBoolean()) {
                if(!state.path("live").asBoolean()) throw new HttpFailure(401,"session_invalid");
                String next=secret(),nextId=Json.id();
                insertRefresh(user,session,nextId,next);
                identity.execute("update identity_refresh_tokens set used_at=clock_timestamp(),replacement_id=?::uuid where user_id=?::uuid and id=?::uuid",
                    nextId,user,presented);
                return rotated(user,session,next);
            }
            if(state.path("recent").asBoolean()&&state.path("childUnused").asBoolean()) {
                // G262: the rotation answer was lost. Reissue for the same session and drop the pair nobody received.
                String next=secret(),nextId=Json.id();
                insertRefresh(user,session,nextId,next);
                identity.execute("update identity_refresh_tokens set revoked_at=clock_timestamp() where user_id=?::uuid and id=?::uuid",
                    user,state.path("replacement").asString());
                identity.execute("update identity_refresh_tokens set replacement_id=?::uuid where user_id=?::uuid and id=?::uuid",nextId,user,presented);
                return rotated(user,session,next);
            }
            // G263: reuse outside the grace condition revokes the whole family; committed before answering 401.
            identity.execute("update identity_sessions set revoked_at=coalesce(revoked_at,clock_timestamp()) where user_id=?::uuid and id=?::uuid",user,session);
            identity.execute("update identity_refresh_tokens set revoked_at=coalesce(revoked_at,clock_timestamp()) where user_id=?::uuid and session_id=?::uuid",user,session);
            return null;
        });
        if(result==null) {
            org.slf4j.LoggerFactory.getLogger(Identity.class).warn("refresh_reuse_revoked_session");
            throw new HttpFailure(401,"session_invalid");
        }
        return result;
    }
    private void insertRefresh(String user,String session,String id,String token) {
        identity.execute("""
            insert into identity_refresh_tokens(user_id,id,session_id,token_hash,expires_at)
            values(?::uuid,?::uuid,?::uuid,decode(?,'hex'),?::timestamptz)
            """,user,id,session,Json.digest(token),Instant.now().plus(Duration.ofDays(30)).toString());
    }
    private JsonNode rotated(String user,String session,String next) {
        Instant now=Instant.now(),expires=now.plus(Duration.ofDays(30));
        identity.execute("update identity_sessions set expires_at=?::timestamptz where user_id=?::uuid and id=?::uuid",expires.toString(),user,session);
        var accountProfile=profile(identity,user);
        var response=Json.object().put("accountId",user).put("sessionId",session)
            .put("accessToken",Security.issue(encoder,user,session,accountProfile.path("plan").asString(),accountProfile.at("/timeContext/timezone").asString(),now)).put("accessExpiresAt",now.plusSeconds(900).toString())
            .put("refreshToken",next).put("refreshExpiresAt",expires.toString());
        response.set("profile",accountProfile);return response;
    }
    public void revoke(String token) {
        transactions.executeWithoutResult(status->{
            var sessions=identity.rows("select jsonb_build_object('user',user_id,'id',id) from identity_sessions where revoke_secret_hash=decode(?,'hex') for update",Json.digest(token));
            if(sessions.isEmpty()) return;
            var session=sessions.getFirst();String user=session.path("user").asString(),id=session.path("id").asString();
            identity.execute("update identity_sessions set revoked_at=coalesce(revoked_at,now()) where user_id=?::uuid and id=?::uuid",user,id);
            identity.execute("update identity_refresh_tokens set revoked_at=coalesce(revoked_at,now()) where user_id=?::uuid and session_id=?::uuid",user,id);
        });
    }
    private String secret() {byte[] bytes=new byte[32];random.nextBytes(bytes);return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);}
    private JsonNode session(String user,String device) {
        Instant now=Instant.now();String session=Json.id(),refresh=secret(),revoke=secret();
        identity.execute("""
            insert into identity_sessions(user_id,id,device_id,revoke_secret_hash,expires_at,created_at)
            values(?::uuid,?::uuid,?::uuid,decode(?,'hex'),?::timestamptz,?::timestamptz)
            """,user,session,device,Json.digest(revoke),now.plus(Duration.ofDays(30)).toString(),now.toString());
        identity.execute("""
            insert into identity_refresh_tokens(user_id,id,session_id,token_hash,expires_at)
            values(?::uuid,?::uuid,?::uuid,decode(?,'hex'),?::timestamptz)
            """,user,Json.id(),session,Json.digest(refresh),now.plus(Duration.ofDays(30)).toString());
        var accountProfile=profile(identity,user);
        ObjectNode response=Json.object().put("accountId",user).put("sessionId",session)
            .put("accessToken",Security.issue(encoder,user,session,accountProfile.path("plan").asString(),accountProfile.at("/timeContext/timezone").asString(),now)).put("accessExpiresAt",now.plusSeconds(900).toString())
            .put("refreshToken",refresh).put("refreshExpiresAt",now.plus(Duration.ofDays(30)).toString()).put("revokeToken",revoke);
        response.set("profile",accountProfile);return response;
    }
    private static void validatePassword(String value) {
        int count=value.codePointCount(0,value.length());
        if(count<8||count>128) throw new BusinessFailure("validation_failed");
    }
    static JsonNode profile(Sql db,String user) {
        return db.one("""
            select jsonb_build_object('accountId',id,'displayName',display_name,
            'timeContext',jsonb_build_object('timezone',timezone,'dayStartHour',day_start_hour),
            'plan',plan,'onboardedAt',case when onboarded_at is null then null else to_char(onboarded_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') end,
            'analyticsConsentAt',case when analytics_consent_at is null then null else to_char(analytics_consent_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') end,
            'revision',revision::text,'streaksEnabled',streaks_enabled,'streakReminderTime',left(streak_reminder_time::text,5),
            'briefingLayout',briefing_layout,'briefingTime',left(briefing_time::text,5),
            'aiConsentAt',case when ai_consent_at is null then null else to_char(ai_consent_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') end,
            'aiConsentProvider',ai_consent_provider) from users where id=?::uuid and deleted_at is null
            """,user);
    }
    public void lockAccount(String user) {
        domain.one("select to_jsonb(id) from users where id=?::uuid and deleted_at is null for update",user);
    }
    public void onboard(String user,JsonNode command,String revision) {
        // Only region IDs: LogicalDay refuses offsets like "+05:00", which would then fail every later command.
        if(!java.time.ZoneId.getAvailableZoneIds().contains(command.at("/timeContext/timezone").asString())) throw new BusinessFailure("validation_failed");
        domain.execute("update users set timezone=?,day_start_hour=?::int,onboarded_at=case when ?::boolean then coalesce(onboarded_at,now()) else onboarded_at end,analytics_consent_at=case when ?::boolean then coalesce(analytics_consent_at,now()) else null end,updated_at=now(),revision=?::bigint where id=?::uuid and deleted_at is null",
            command.at("/timeContext/timezone").asString(),command.at("/timeContext/dayStartHour").asString(),command.path("completed").asString(),command.path("analyticsConsent").asString(),revision,user);
    }
    public void patchPreferences(String user,JsonNode command,String revision) {
        var patch=command.path("patch");
        domain.execute("""
            update users set streaks_enabled=coalesce(?::boolean,streaks_enabled),
            streak_reminder_time=case when ?::boolean then ?::time else streak_reminder_time end,
            briefing_layout=case when ?::boolean then ?::jsonb else briefing_layout end,
            briefing_time=case when ?::boolean then ?::time else briefing_time end,
            updated_at=now(),revision=?::bigint where id=?::uuid and deleted_at is null
            """,patch.path("streaksEnabled").asString(null),Boolean.toString(patch.has("streakReminderTime")),
            patch.path("streakReminderTime").asString(null),
            // Q146: the whole list is one LWW field; JSON null (automatic order) becomes SQL NULL.
            Boolean.toString(patch.has("briefingLayout")),patch.path("briefingLayout").isArray()?patch.path("briefingLayout").toString():null,
            Boolean.toString(patch.has("briefingTime")),patch.path("briefingTime").asString(null),revision,user);
    }
    /** REQ-IA-013 (Q184): the AI consent as recorded, {aiConsentAt, aiConsentProvider}; both null without consent. */
    public JsonNode aiConsent(String user) {
        var profile=profile(domain,user);
        var consent=Json.object();
        consent.set("aiConsentAt",profile.path("aiConsentAt"));consent.set("aiConsentProvider",profile.path("aiConsentProvider"));
        return consent;
    }
    /** Q184 / REQ-IA-023: every provider the recorded consent covers, the main one and the fallback; empty without consent. */
    public Set<String> aiConsentProviders(String user) {
        var row=domain.one("select jsonb_build_array(ai_consent_provider,ai_consent_fallback) from users where id=?::uuid and deleted_at is null",user);
        var providers=new java.util.HashSet<String>();
        row.forEach(id->{if(id.isString()) providers.add(id.asString());});
        return providers;
    }
    /**
     * Q185: records the consent with the server's clock, the effective provider and its fallback (or null), or clears them
     * (provider null), under the revision the feed allocated. The caller publishes the profile.
     */
    public void setAiConsent(String user,String provider,String fallback,String revision) {
        domain.execute("""
            update users set ai_consent_at=case when ?::text is null then null else now() end,ai_consent_provider=?::text,ai_consent_fallback=?::text,
            updated_at=now(),revision=?::bigint where id=?::uuid and deleted_at is null
            """,provider,provider,fallback,revision,user);
    }
    /** REQ-AGD-001a: an online flow bound to a session is refused once the session is revoked or expired. */
    public boolean sessionActive(String user,String session) {
        return !identity.rows("select to_jsonb(id) from identity_sessions where user_id=?::uuid and id=?::uuid and revoked_at is null and expires_at>now()",user,session).isEmpty();
    }
    public List<Entity> projections(String user) { return List.of(new Entity("profile",profile(domain,user))); }
    /** REQ-CTA-012: the account's e-mail, which only Identity reads, for the export. */
    public String email(String user) {
        return identity.one("select to_jsonb(email) from users where id=?::uuid and deleted_at is null",user).asString();
    }
}
