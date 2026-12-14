package dev.ritmo.gamification;

import dev.ritmo.habits.HabitTypeCorrected;
import dev.ritmo.habits.Habits.NegativeSeries;
import dev.ritmo.shared.Entity;
import dev.ritmo.shared.Sql;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.BiPredicate;
import java.util.function.ToIntBiFunction;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Service;

/**
 * REQ-HAB-009 / Q135 / Q295: one derived record per habit, in days for daily series and in weeks for a weekly quota,
 * following the rule in force today. Planning and applying run under the sync account lock.
 */
@Service
public class HabitRecords {
    private static final String PROJECTION="jsonb_build_object('habitId',s.habit_id,'longestStreak',s.longest_streak,'revision',s.revision::text)";
    private final Sql db;

    HabitRecords(@Qualifier("domainSql") Sql db) {this.db=db;}
    public record Change(String habitId,int longest) {}

    public List<Change> plan(String user,LocalDate today,Map<String,LocalDate> starts,Map<LocalDate,Set<String>> activity,
        Set<LocalDate> protections,BiPredicate<String,LocalDate> isDue,Map<String,List<LocalDate>> weeklyDays,ToIntBiFunction<String,LocalDate> quota,
        List<NegativeSeries> negatives) {
        var stored=new HashMap<String,Integer>();var kept=new HashMap<String,Integer>();
        db.rows("select jsonb_build_object('habit',habit_id,'longest',longest_streak,'kept',kept_days) from habit_streaks where user_id=?::uuid",user)
            .forEach(row->{stored.put(row.path("habit").asString(),row.path("longest").asInt());kept.put(row.path("habit").asString(),row.path("kept").asInt());});
        var changes=new ArrayList<Change>();
        var negativeRecords=new HashMap<String,Integer>();
        for(var series:negatives) negativeRecords.put(series.habitId(),
            RewardPolicy.negativeCrossings(today,series).keySet().stream().mapToInt(Integer::intValue).max().orElse(0));
        starts.forEach((habit,start)->{
            if(negativeRecords.containsKey(habit)) {
                // Q316: a retroactive relapse cuts the current series and keeps the record already reached. Older series of a
                // reactivated habit are only known through it, so it never goes down.
                int longest=Math.max(negativeRecords.get(habit),kept.getOrDefault(habit,0));
                if(longest>stored.getOrDefault(habit,0)) changes.add(new Change(habit,longest));
                return;
            }
            // Q325: the days reached before a type correction stay in the record, whose unit under a weekly quota is the week.
            // Every weekly series of the habit counts for the record; a reactivation never joins them (Q134/Q301).
            int longest=quota.applyAsInt(habit,today)>0
                ?weeklyDays.entrySet().stream().filter(series->Series.habitOf(series.getKey()).equals(habit))
                    .mapToInt(series->RewardPolicy.longestWeekly(today,Series.startOf(series.getKey(),start),series.getValue(),day->quota.applyAsInt(habit,day)))
                    .max().orElse(0)
                :Math.max(kept.getOrDefault(habit,0),RewardPolicy.longestDaily(today,habit,activity,protections,day->isDue.test(habit,day)));
            if(!Integer.valueOf(longest).equals(stored.get(habit))&&(longest>0||stored.containsKey(habit))) changes.add(new Change(habit,longest));
        });
        changes.sort(java.util.Comparator.comparing(Change::habitId));
        return changes;
    }

    /** Q325: runs in the transaction of the correction, after the closing series of a negative habit was evaluated. */
    @EventListener public void onHabitTypeCorrected(HabitTypeCorrected event) {
        db.execute("update habit_streaks set kept_days=greatest(kept_days,longest_streak) where user_id=?::uuid and habit_id=?::uuid",event.userId(),event.habitId());
    }

    public Entity apply(String user,Change change,String revision) {
        var value=db.one("""
            insert into habit_streaks as s(user_id,habit_id,longest_streak,revision) values(?::uuid,?::uuid,?::int,?::bigint)
            on conflict(user_id,habit_id) do update set longest_streak=excluded.longest_streak,revision=excluded.revision
            returning %s
            """.formatted(PROJECTION),user,change.habitId(),Integer.toString(change.longest()),revision);
        return new Entity("habitStreak",value);
    }

    public List<Entity> projections(String user) {
        return db.rows("""
            select %s from habit_streaks s join habits h on h.user_id=s.user_id and h.id=s.habit_id
            where s.user_id=?::uuid and h.deleted_at is null
            """.formatted(PROJECTION),user).stream().map(value->new Entity("habitStreak",value)).toList();
    }
}
