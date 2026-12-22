package dev.ritmo.identity;

import dev.ritmo.shared.Database.TenantTransactions;
import dev.ritmo.shared.HttpFailure;
import dev.ritmo.shared.RateLimits;
import dev.ritmo.shared.Sql;
import java.util.List;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * REQ-CTA-011 (Q169, Q349-Q353): the deletion of an account and the minimal record that survives it.
 *
 * <p>The confirmation revokes everything at once, in one Identity transaction: the e-mail and its key become a hash (the
 * same e-mail can register again at once), the password an unusable value, the other personal columns are cleared, every
 * session and refresh token is revoked (the rows stay, to answer {@code account_deleted}), password links are deleted and
 * web contexts are closed. After the commit, {@link AccountDeleted} lets other modules revoke third-party grants. The
 * domain rows are erased by the daily purge, which asks here which accounts wait for it and marks them purged.
 */
@Service
public class AccountDeletion {
    private static final Logger LOG=LoggerFactory.getLogger(AccountDeletion.class);
    /** Never a real e-mail key: those are e-mail addresses, with an {@code @}. */
    private static final String HASHED="'deleted:'||encode(sha256(convert_to(id::text||':'||email_key,'UTF8')),'hex')";
    private final Sql identity,domain;
    private final TransactionTemplate transactions;
    private final ApplicationEventPublisher events;
    private final RateLimits limits;
    private final TenantTransactions tenant;
    public AccountDeletion(@Qualifier("identitySql") Sql identity,@Qualifier("domainSql") Sql domain,
        @Qualifier("identityTransactions") TransactionTemplate transactions,ApplicationEventPublisher events,RateLimits limits,
        TenantTransactions tenant) {
        this.identity=identity;this.domain=domain;this.transactions=transactions;this.events=events;this.limits=limits;
        this.tenant=tenant;
    }

    /**
     * Q349: the current password confirms the deletion; a wrong one answers 403 (never 401, which the app reads as a lost
     * session) and changes nothing. Attempts are limited per account before the password is checked.
     */
    public void delete(String user,String password) {
        limits.checkAccountDeletion(user);
        transactions.executeWithoutResult(status->{
            var rows=identity.rows("select jsonb_build_object('hash',password_hash) from users where id=?::uuid and deleted_at is null for update",user);
            if(rows.isEmpty()) throw new HttpFailure(401,"account_deleted");
            if(!Passwords.matches(password,rows.getFirst().path("hash").asString())) throw new HttpFailure(403,"invalid_credentials");
            identity.execute("""
                update users set email=%1$s,email_key=%1$s,password_hash='!',display_name='Conta excluída',timezone='UTC',day_start_hour=4,
                onboarded_at=null,analytics_consent_at=null,streaks_enabled=true,streak_reminder_time=null,briefing_layout=null,briefing_time=null,
                ai_consent_at=null,ai_consent_provider=null,ai_consent_fallback=null,deleted_at=now(),updated_at=now()
                where id=?::uuid and deleted_at is null
                """.formatted(HASHED),user);
            identity.execute("update identity_sessions set revoked_at=coalesce(revoked_at,now()) where user_id=?::uuid",user);
            identity.execute("update identity_refresh_tokens set revoked_at=coalesce(revoked_at,now()) where user_id=?::uuid",user);
            identity.execute("delete from identity_password_resets where user_id=?::uuid",user);
            identity.execute("""
                update identity_web_contexts set state='closed',closed_at=coalesce(closed_at,now()),close_reason='deletion'
                where user_id=?::uuid and state in ('reserved','authenticated')
                """,user);
        });
        LOG.info("account_deletion status=confirmed");
        events.publishEvent(new AccountDeleted(user));
    }

    /** Q352: true once the account was deleted, for the access tokens that outlive it (up to 15 minutes). */
    public boolean deleted(String user) {
        // The pooled domain role reads its own users row (V2 grant on deleted_at, RLS account_profile).
        return tenant.run(user,()->domain.rows("select to_jsonb(deleted_at is not null) from users where id=?::uuid",user)
            .stream().findFirst().map(row->row.asBoolean()).orElse(false));
    }

    /** Q350: deleted accounts whose domain rows still wait for the purge, oldest deletion first. */
    public List<String> pendingPurges(int limit) {
        if(limit<1||limit>1000) throw new IllegalArgumentException("Invalid purge page bound");
        return identity.rows("""
            select to_jsonb(id) from users where deleted_at is not null and purged_at is null order by deleted_at,id limit ?::int
            """,Integer.toString(limit)).stream().map(row->row.asString()).toList();
    }

    /** Deleted accounts waiting for the purge for more than a day: the operational signal of a stuck job (no PII). */
    public int overduePurges() {
        return identity.one("select to_jsonb(count(*)) from users where deleted_at is not null and purged_at is null and deleted_at<now()-interval '24 hours'").asInt();
    }

    /**
     * After the domain purge of the account: Identity's own leftovers go (password links, web contexts and the
     * installations only they used) and the account is marked purged. The users row and the revoked sessions remain.
     */
    public void markPurged(String user) {
        transactions.executeWithoutResult(status->{
            identity.one("select to_jsonb(id) from users where id=?::uuid and deleted_at is not null for update",user);
            identity.execute("delete from identity_password_resets where user_id=?::uuid",user);
            var installations=identity.rows("""
                select coalesce(jsonb_agg(distinct installation_id),'[]') from identity_web_contexts where user_id=?::uuid or expected_account_id=?::uuid
                """,user,user).getFirst();
            // A context authenticated as another account that only expected this one keeps its session, without the reference.
            identity.execute("update identity_web_contexts set expected_account_id=null where expected_account_id=?::uuid and user_id is not null and user_id<>?::uuid",user,user);
            identity.execute("delete from identity_web_contexts where user_id=?::uuid or expected_account_id=?::uuid",user,user);
            identity.execute("""
                delete from identity_web_installations i where i.installation_id in (select value::uuid from jsonb_array_elements_text(?::jsonb))
                and not exists(select 1 from identity_web_contexts c where c.installation_id=i.installation_id)
                """,installations.toString());
            identity.execute("update users set purged_at=now() where id=?::uuid and deleted_at is not null and purged_at is null",user);
        });
    }

    /**
     * Sessions of purged accounts are kept only to answer {@code account_deleted}; once the session and all its refresh
     * tokens expired, they go (the refresh tokens with their session). Bounded per run.
     */
    public int sweepExpiredSessions(int limit) {
        if(limit<1||limit>10000) throw new IllegalArgumentException("Invalid session sweep bound");
        return identity.rows("""
            with expired as (
              select s.user_id,s.id from identity_sessions s join users u on u.id=s.user_id and u.purged_at is not null
              where s.expires_at<=now() and not exists(select 1 from identity_refresh_tokens t where t.user_id=s.user_id and t.session_id=s.id and t.expires_at>now())
              order by s.expires_at limit ?::int)
            delete from identity_sessions s using expired e where s.user_id=e.user_id and s.id=e.id returning to_jsonb(s.id)
            """,Integer.toString(limit)).size();
    }
}
