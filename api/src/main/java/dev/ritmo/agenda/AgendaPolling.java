package dev.ritmo.agenda;
import dev.ritmo.identity.AccountInventory;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * REQ-AGD-004/004a: every account is refreshed every 15 minutes. With the webhook on, Google's notifications bring changes
 * sooner and this cycle renews their channels; it stays because Google drops a few notifications and a calendar may take
 * no channel. The tick only queues the accounts: Google is read by the Agenda's own worker, never by the shared scheduler.
 */
@Component
@ConditionalOnProperty(name="ritmo.agenda.polling-enabled",havingValue="true",matchIfMissing=true)
class AgendaPolling {
    private static final Logger LOG=LoggerFactory.getLogger(AgendaPolling.class);
    private static final int PAGE=200;
    private final AccountInventory inventory;private final Agenda agenda;private final dev.ritmo.shared.ErrorReports reports;private final boolean quarantined;
    AgendaPolling(AccountInventory inventory,Agenda agenda,dev.ritmo.shared.ErrorReports reports,@Value("${ritmo.operations.quarantined:false}") boolean quarantined) {
        this.inventory=inventory;this.agenda=agenda;this.reports=reports;this.quarantined=quarantined;
    }
    @Scheduled(fixedDelayString="${ritmo.agenda.poll-ms:900000}",initialDelayString="${ritmo.agenda.poll-ms:900000}")
    void tick() {
        if(quarantined) return;
        try {
            String after=null;
            for(;;) {
                var page=inventory.page(after,PAGE);
                page.forEach(agenda::requestRefresh);
                if(page.size()<PAGE) return;
                after=page.getLast();
            }
        } catch(RuntimeException failure) {LOG.warn("agenda polling inventory failed type={}",failure.getClass().getSimpleName());reports.capture(failure,"job.agenda-polling");}
    }
}
