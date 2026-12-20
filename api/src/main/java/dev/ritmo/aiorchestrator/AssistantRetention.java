package dev.ritmo.aiorchestrator;

import dev.ritmo.shared.Database.TenantTransactions;
import dev.ritmo.shared.Sql;
import java.time.Clock;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

/**
 * G280 (Q360): after 90 days the text of a request and the arguments of each proposal leave assistant_actions; time, cost
 * and outcome stay. The idempotency record of /ai/interpret, which holds the same arguments, goes at the same age. Runs from
 * the daily retention job, per account, in bounded batches over the retention connections (short timeouts, under RLS).
 */
@Service
public class AssistantRetention {
    static final long RETENTION_SECONDS=90L*86400;
    private final Sql db;private final TenantTransactions transactions;private final Clock clock;private final int batch;
    AssistantRetention(@Qualifier("retentionSql") Sql db,@Qualifier("retentionTransactions") TenantTransactions transactions,Clock clock,
        @Value("${ritmo.sync-retention.batch-records:500}") int batch) {
        if(batch<1||batch>5000) throw new IllegalArgumentException("Invalid retention bounds");
        this.db=db;this.transactions=transactions;this.clock=clock;this.batch=batch;
    }
    /** One bounded batch of the account; returns how many rows were scrubbed or removed (a full batch means more may wait). */
    public int expire(String user) {
        String cutoff=clock.instant().minusSeconds(RETENTION_SECONDS).toString(),limit=Integer.toString(batch);
        return transactions.run(user,()->{
            db.one("select jsonb_build_array(set_config('statement_timeout','2000',true),set_config('lock_timeout','500',true))");
            int scrubbed=db.rows("""
                with doomed as (select id from assistant_actions where user_id=?::uuid and created_at<?::timestamptz
                 and (transcript is not null or tool_args is not null) order by created_at limit ?::int)
                update assistant_actions a set transcript=null,tool_args=null from doomed d where a.user_id=?::uuid and a.id=d.id returning to_jsonb(a.id)
                """,user,cutoff,limit,user).size();
            int removed=db.rows("""
                with doomed as (select id from ai_interpret_requests where user_id=?::uuid and created_at<?::timestamptz order by created_at limit ?::int)
                delete from ai_interpret_requests r using doomed d where r.user_id=?::uuid and r.id=d.id returning to_jsonb(r.id)
                """,user,cutoff,limit,user).size();
            return scrubbed+removed;
        });
    }
}
