package dev.ritmo.gamification;

import java.time.LocalDate;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.junit.jupiter.api.Test;
import static org.assertj.core.api.Assertions.assertThat;

class RewardPolicyTests {
    @Test void aPartialQuantitativeRegistrationCanReachTheCatalogThresholdWithoutACompletedHabit() {
        var start=LocalDate.of(2026,8,1);
        var today=start.plusDays(99);
        var starts=Map.of("binary",start,"quantitative",start);
        var activity=new HashMap<LocalDate,Set<String>>();
        var registrations=new HashMap<LocalDate,Integer>();
        for(int offset=0;offset<99;offset++) {
            var day=start.plusDays(offset);
            activity.put(day,Set.of("binary","global"));
            registrations.put(day,1);
        }
        activity.put(today,Set.of("global"));
        registrations.put(today,1);
        var awards=RewardPolicy.evaluate(today,starts,activity,registrations,List.of(),Set.of());
        assertThat(awards).contains(new RewardPolicy.Award("habits_100",null,null,today));
        assertThat(awards).noneMatch(award->award.code().equals("perfect_day")||"quantitative".equals(award.habitId()));

        activity.remove(today);
        registrations.remove(today);
        assertThat(RewardPolicy.evaluate(today,starts,activity,registrations,List.of(),Set.of()))
            .noneMatch(award->award.code().equals("habits_100"));
    }

    @Test void weeklyMilestonesCountCompleteWeeksThatReachTheQuotaAndSkipThePartialFirstWeek() {
        // Habit created on Wednesday 2026-09-02; Mondays from 2026-09-07. Each week meets the quota of two.
        var start=LocalDate.of(2026,9,2);
        var days=new java.util.ArrayList<LocalDate>(List.of(start,start.plusDays(1)));
        for(int week=0;week<4;week++) {
            var monday=LocalDate.of(2026,9,7).plusWeeks(week);
            days.add(monday);days.add(monday.plusDays(2));
        }
        var today=LocalDate.of(2026,10,3);
        var awards=RewardPolicy.evaluate(today,Map.of("weekly",start),Map.of(),Map.of(),List.of(),Set.of(),(id,day)->false,
            Map.of("weekly",days),(id,day)->2);
        // Q120/Q279/Q288: the fourth complete week reaches its quota on Wednesday 2026-09-30.
        assertThat(awards).containsExactly(new RewardPolicy.Award("weeks_4","weekly",50,LocalDate.of(2026,9,30)));

        var crossings=RewardPolicy.weeklyCrossings(LocalDate.of(2026,9,23),start,days.subList(0,8),day->2);
        assertThat(crossings).containsOnlyKeys(1,2,3);
        days.remove(LocalDate.of(2026,9,16));
        assertThat(RewardPolicy.weeklyCrossings(today,start,days,day->2)).doesNotContainKey(4);
        assertThat(RewardPolicy.weeklyCrossings(today,start,days,day->day.isBefore(LocalDate.of(2026,9,21))?0:2)).containsOnlyKeys(1,2);
    }

    @Test void aReactivatedWeeklyHabitStartsItsWeeksAfterThePartialWeekOfTheRestartAndNeverJoinsTheOldSeries() {
        // Q279/Q301: three weeks in the old series; reactivated on Wednesday 2026-09-23, so the new series counts from 2026-09-28.
        var start=LocalDate.of(2026,9,7);
        var old=List.of(start,start.plusWeeks(1),start.plusWeeks(2));
        var renewed=List.of(LocalDate.of(2026,9,24),LocalDate.of(2026,9,28),LocalDate.of(2026,10,5),LocalDate.of(2026,10,12),LocalDate.of(2026,10,19));
        var awards=RewardPolicy.evaluate(LocalDate.of(2026,10,20),Map.of("weekly",start),Map.of(),Map.of(),List.of(),Set.of(),(id,day)->false,
            Map.of("weekly",old,Series.of("weekly",LocalDate.of(2026,9,23),LocalDate.of(2026,9,23)),renewed),(id,day)->id.equals("weekly")?1:0);
        assertThat(awards).containsExactly(new RewardPolicy.Award("weeks_4","weekly",50,LocalDate.of(2026,10,19)));
    }

    @Test void aWeeklyQuotaIsOutsideThePerfectDay() {
        var day=LocalDate.of(2026,9,7);
        var starts=Map.of("daily",day,"weekly",day);
        BiPredicateHolder.due=(id,date)->id.equals("daily");
        var awards=RewardPolicy.evaluate(day,starts,Map.of(day,Set.of("daily","global")),Map.of(day,2),List.of(),Set.of(),BiPredicateHolder.due);
        assertThat(awards).contains(new RewardPolicy.Award("perfect_day",null,null,day));
    }
    private static final class BiPredicateHolder {static java.util.function.BiPredicate<String,LocalDate> due;}
}
