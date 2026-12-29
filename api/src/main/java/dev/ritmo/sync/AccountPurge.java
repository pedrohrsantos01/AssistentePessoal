package dev.ritmo.sync;

import dev.ritmo.agenda.Agenda;
import dev.ritmo.aiorchestrator.Assistant;
import dev.ritmo.gamification.Gamification;
import dev.ritmo.habits.Habits;
import dev.ritmo.identity.AccountDeletion;
import dev.ritmo.shared.Database.TenantTransactions;
import dev.ritmo.shared.Sql;
import dev.ritmo.tasks.Tasks;
import java.util.List;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

/**
 * REQ-CTA-011 (Q350): the physical purge of deleted accounts. Sync already depends on every domain module, so it
 * orchestrates: each module erases its own tables, all in one tenant transaction of the account (app.user_id set, RLS on),
 * and sync erases its feed, receipts, snapshots and excluded ids. Identity then marks the account purged, keeping the
 * users row as a tombstone without personal data. A failure leaves the account pending for the next batch.
 */
@Service
public class AccountPurge {
    private static final Logger LOG=LoggerFactory.getLogger(AccountPurge.class);
    /** Child tables first: items reference their snapshot. */
    private static final List<String> SYNC_TABLES=List.of("sync_snapshot_items","sync_snapshots","sync_changes","sync_operation_receipts",
        "sync_batches","sync_deleted_ids","sync_account_state");
    /** status: complete (nothing left in this batch), pending (a full batch, more may wait), failed (some account failed) or quarantined. */
    public record Result(String status,int purged,int failed,int sessionsRemoved) {}
    private final AccountDeletion accounts;private final TenantTransactions transactions;private final Sql db;
    private final Gamification xp;private final Habits habits;private final Tasks tasks;private final Agenda agenda;private final Assistant assistant;
    private final int batch;private final boolean quarantined;private final dev.ritmo.shared.ErrorReports reports;
    AccountPurge(AccountDeletion accounts,TenantTransactions transactions,@Qualifier("domainSql") Sql db,Gamification xp,Habits habits,Tasks tasks,Agenda agenda,Assistant assistant,dev.ritmo.shared.ErrorReports reports,
        @Value("${ritmo.account-purge.accounts:10}") int batch,@Value("${ritmo.operations.quarantined:false}") boolean quarantined) {
        if(batch<1||batch>100) throw new IllegalArgumentException("Invalid account purge batch");
        this.accounts=accounts;this.transactions=transactions;this.db=db;this.xp=xp;this.habits=habits;this.tasks=tasks;this.agenda=agenda;this.assistant=assistant;
        this.reports=reports;this.batch=batch;this.quarantined=quarantined;
    }
    /** One bounded batch: at most {@code accounts} deleted accounts, then the expired sessions of purged ones. */
    public Result run() {
        if(quarantined) return new Result("quarantined",0,0,0);
        var pending=accounts.pendingPurges(batch);
        int purged=0,failed=0;
        for(String user:pending) {
            try {purge(user);purged++;}
            catch(RuntimeException failure) {failed++;LOG.warn("Account purge failed type={}",failure.getClass().getSimpleName());reports.capture(failure,"job.account-purge");}
        }
        int sessions=accounts.sweepExpiredSessions(batch*20);
        String status=failed>0?"failed":pending.size()==batch?"pending":"complete";
        return new Result(status,purged,failed,sessions);
    }
    private void purge(String user) {
        // A Google grant left by a failure at deletion time is still revoked before the rows go.
        agenda.forget(user);
        transactions.run(user,()->{
            db.one("select jsonb_build_array(set_config('statement_timeout','60000',true),set_config('lock_timeout','5000',true))");
            // Gamification first: habit_streaks references habits without cascade.
            xp.purge(user);habits.purge(user);tasks.purge(user);agenda.purge(user);assistant.purge(user);
            for(String table:SYNC_TABLES) db.execute("delete from "+table+" where user_id=?::uuid",user);
            return null;
        });
        accounts.markPurged(user);
    }
    /** Accounts deleted more than a day ago and still not purged: what an operator alert watches in the status line. */
    int overdue() {return accounts.overduePurges();}
}
