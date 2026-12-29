package dev.ritmo.sync;

import java.util.concurrent.atomic.AtomicBoolean;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * REQ-CTA-011 (Q350): the daily purge of deleted accounts. Each run takes batches until none is left or the time budget
 * ends; quarantine pauses it, as the sync retention. Every run ends with one status line without account ids or personal
 * data ({@code status}, counts and {@code overdue}: accounts deleted more than 24 h ago and still waiting), which is what
 * operation watches: the external detector has no hook for jobs inside the API (spec/07 §5).
 */
@Component
@ConditionalOnProperty(name="ritmo.account-purge.enabled",havingValue="true",matchIfMissing=true)
class AccountPurgeJob {
    private static final Logger LOG=LoggerFactory.getLogger(AccountPurgeJob.class);
    private final AccountPurge purge;private final dev.ritmo.shared.ErrorReports reports;private final long budgetNanos;private final boolean quarantined;
    private final AtomicBoolean running=new AtomicBoolean();
    AccountPurgeJob(AccountPurge purge,dev.ritmo.shared.ErrorReports reports,@Value("${ritmo.account-purge.budget-ms:300000}") long budget,
        @Value("${ritmo.account-purge.poll-ms:86400000}") long poll,@Value("${ritmo.account-purge.initial-delay-ms:60000}") long initialDelay,
        @Value("${ritmo.operations.quarantined:false}") boolean quarantined) {
        if(budget<1000||budget>3600000||poll<1000||poll>86400000||initialDelay<100||initialDelay>86400000)
            throw new IllegalArgumentException("Invalid account purge bounds");
        this.purge=purge;this.reports=reports;this.budgetNanos=budget*1000000;this.quarantined=quarantined;
    }
    @Scheduled(scheduler="retentionTaskScheduler",fixedDelayString="${ritmo.account-purge.poll-ms:86400000}",
        initialDelayString="${ritmo.account-purge.initial-delay-ms:60000}")
    void tick() {
        if(quarantined||!running.compareAndSet(false,true)) return;
        long started=System.nanoTime();int purged=0,failed=0,sessions=0;String status="complete";
        try {
            for(;;) {
                var result=purge.run();
                purged+=result.purged();failed+=result.failed();sessions+=result.sessionsRemoved();status=result.status();
                // A batch that purged nothing (every account failed) is not repeated in this run.
                if(!result.status().equals("pending")||result.purged()==0||System.nanoTime()-started>=budgetNanos) break;
            }
            if(failed>0) status="failed";
            LOG.info("Account purge status={} purged={} failed={} sessionsRemoved={} overdue={}",status,purged,failed,sessions,purge.overdue());
        } catch(RuntimeException failure) {LOG.warn("Account purge status=error type={}",failure.getClass().getSimpleName());reports.capture(failure,"job.account-purge");}
        finally {running.set(false);}
    }
}
