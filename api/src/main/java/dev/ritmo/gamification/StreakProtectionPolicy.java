package dev.ritmo.gamification;

import java.time.LocalDate;
import java.time.YearMonth;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;
import java.util.function.BiPredicate;

final class StreakProtectionPolicy {
    private static final int MONTHLY_ALLOWANCE=2;

    private StreakProtectionPolicy() {}

    static Set<LocalDate> plan(LocalDate today,Map<LocalDate,Set<String>> activity,Set<LocalDate> confirmed) {
        return plan(today,activity,confirmed,(id,day)->true);
    }

    static Set<LocalDate> plan(LocalDate today,Map<LocalDate,Set<String>> activity,Set<LocalDate> confirmed,
        BiPredicate<String,LocalDate> isDue) {
        var dates=new TreeSet<>(activity.keySet());
        dates.addAll(confirmed);
        dates.tailSet(today,true).clear();
        dates.add(today);
        var protectedDays=new HashSet<>(confirmed);
        var used=new HashMap<YearMonth,Integer>();
        confirmed.forEach(day->used.merge(YearMonth.from(day),1,Integer::sum));
        boolean released;
        do {
            var pass=new Pass(activity,protectedDays,used,isDue);
            LocalDate next=dates.first();
            for(var target:dates) {
                // No live series means the empty days until the next fact or reservation are irrelevant.
                while(!pass.active.isEmpty()&&next.isBefore(target)) {pass.step(next);next=next.plusDays(1);}
                if(target.isBefore(today)) {pass.step(target);next=target.plusDays(1);}
            }
            released=pass.released;
            // A release can make room for an earlier gap in the same month.
        } while(released);
        return protectedDays;
    }

    private static final class Pass {
        private final Map<LocalDate,Set<String>> activity;
        private final Set<LocalDate> protectedDays;
        private final Map<YearMonth,Integer> used;
        private final Set<String> active=new HashSet<>();
        private final BiPredicate<String,LocalDate> isDue;
        private boolean released;

        Pass(Map<LocalDate,Set<String>> activity,Set<LocalDate> protectedDays,Map<YearMonth,Integer> used,BiPredicate<String,LocalDate> isDue) {
            this.activity=activity;this.protectedDays=protectedDays;this.used=used;this.isDue=isDue;
        }

        void step(LocalDate day) {
            var done=activity.getOrDefault(day,Set.of());
            var month=YearMonth.from(day);
            var missing=active.stream().filter(id->!done.contains(id)&&isDue.test(id,day)).toList();
            boolean needed=!missing.isEmpty();
            if(protectedDays.contains(day)) {
                if(!needed) {protectedDays.remove(day);used.merge(month,-1,Integer::sum);released=true;}
            } else if(needed&&used.getOrDefault(month,0)<MONTHLY_ALLOWANCE) {
                protectedDays.add(day);used.merge(month,1,Integer::sum);
            }
            if(!protectedDays.contains(day)) active.removeAll(missing);
            active.addAll(done);
        }
    }
}
