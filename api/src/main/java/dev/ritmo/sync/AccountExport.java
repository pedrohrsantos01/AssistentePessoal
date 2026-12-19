package dev.ritmo.sync;

import dev.ritmo.agenda.Agenda;
import dev.ritmo.gamification.Gamification;
import dev.ritmo.gamification.HabitRecords;
import dev.ritmo.gamification.Rewards;
import dev.ritmo.gamification.StreakProtections;
import dev.ritmo.habits.Habits;
import dev.ritmo.identity.Identity;
import dev.ritmo.shared.Database.TenantTransactions;
import dev.ritmo.shared.Entity;
import dev.ritmo.shared.Json;
import dev.ritmo.shared.RateLimits;
import dev.ritmo.tasks.Tasks;
import java.time.Clock;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.Set;
import org.springframework.stereotype.Service;
import tools.jackson.databind.JsonNode;

/**
 * REQ-CTA-012 (Q168, Q352): {@code ritmo-export-v1}, built from the same module projections a snapshot uses, read-only
 * and inside the account's tenant transaction. It carries the profile (at the top), the e-mail and the account's live
 * entities. Out: tombstones, the Agenda's event cache, password, sessions, devices and the technical sync records
 * (feed, receipts, batches, snapshots). Format for people: docs/export-v1.md.
 */
@Service
public class AccountExport {
    static final String FORMAT="ritmo-export-v1";
    /** Kinds a projection can yield that never enter the export. */
    private static final Set<String> EXCLUDED=Set.of("profile","tombstone","calendarEvent");
    private final TenantTransactions transactions;private final Identity identity;private final Habits habits;private final Tasks tasks;
    private final Gamification xp;private final StreakProtections protections;private final Rewards rewards;private final HabitRecords habitRecords;
    private final Agenda agenda;private final RateLimits limits;private final Clock clock;
    AccountExport(TenantTransactions transactions,Identity identity,Habits habits,Tasks tasks,Gamification xp,StreakProtections protections,
        Rewards rewards,HabitRecords habitRecords,Agenda agenda,RateLimits limits,Clock clock) {
        this.transactions=transactions;this.identity=identity;this.habits=habits;this.tasks=tasks;this.xp=xp;this.protections=protections;
        this.rewards=rewards;this.habitRecords=habitRecords;this.agenda=agenda;this.limits=limits;this.clock=clock;
    }
    public JsonNode export(String user) {
        limits.checkAccountExport(user);
        String email=identity.email(user);
        return transactions.run(user,()->{
            var profile=identity.projections(user).getFirst().value();
            var all=new ArrayList<Entity>();
            all.addAll(habits.projections(user));all.addAll(tasks.projections(user));all.addAll(xp.projections(user));
            all.addAll(protections.projections(user));all.addAll(rewards.projections(user));all.addAll(habitRecords.projections(user));
            // The connection and its calendars only: the event cache is Google's, not the person's record (Q168).
            all.addAll(agenda.selection(user));
            all.removeIf(entity->EXCLUDED.contains(entity.kind()));
            all.sort(Comparator.comparing(Entity::key));
            var result=Json.object().put("format",FORMAT).put("exportedAt",clock.instant().truncatedTo(ChronoUnit.MILLIS).toString())
                .put("accountId",user).put("email",email);
            result.set("profile",profile);result.set("entities",Json.entities(all));
            return result;
        });
    }
}
