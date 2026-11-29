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
}
