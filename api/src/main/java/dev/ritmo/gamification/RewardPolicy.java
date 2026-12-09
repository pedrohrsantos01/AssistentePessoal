package dev.ritmo.gamification;

import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.temporal.TemporalAdjusters;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;
import java.util.function.BiPredicate;
import java.util.function.Predicate;
import java.util.function.ToIntBiFunction;

final class RewardPolicy {
    private static final int[] MILESTONES={7,30,100,365};
    private static final int[] PRIZES={50,200,500,2000};
    private static final int[] WEEKLY_MILESTONES={4,13,52};
    private static final int[] WEEKLY_PRIZES={50,200,500};

    record Award(String code,String habitId,Integer amount,LocalDate day) {}

    private RewardPolicy() {}

    static List<Award> evaluate(LocalDate today, Map<String,LocalDate> habitStarts,
        Map<LocalDate,Set<String>> activity, Map<LocalDate,Integer> habitRegistrations,List<LocalDate> tasks, Set<LocalDate> protections) {
        return evaluate(today,habitStarts,activity,habitRegistrations,tasks,protections,(id,day)->true);
    }

    static List<Award> evaluate(LocalDate today,Map<String,LocalDate> habitStarts,
        Map<LocalDate,Set<String>> activity,Map<LocalDate,Integer> habitRegistrations,List<LocalDate> tasks,
        Set<LocalDate> protections,BiPredicate<String,LocalDate> isDue) {
        return evaluate(today,habitStarts,activity,habitRegistrations,tasks,protections,isDue,Map.of(),(id,day)->0);
    }

    /**
     * {@code weeklyDays} holds, per habit, the fulfilled days under a {@code times_per_week} rule; {@code quota} gives N
     * on a day. Weekly milestones count consecutive weeks that reach N, from the first complete week (Q120/Q279/Q288).
     */
    static List<Award> evaluate(LocalDate today,Map<String,LocalDate> habitStarts,
        Map<LocalDate,Set<String>> activity,Map<LocalDate,Integer> habitRegistrations,List<LocalDate> tasks,
        Set<LocalDate> protections,BiPredicate<String,LocalDate> isDue,Map<String,List<LocalDate>> weeklyDays,ToIntBiFunction<String,LocalDate> quota) {
        var result=new ArrayList<Award>();
        var habitDays=new HashMap<String,List<LocalDate>>();
        var explicit=new ArrayList<LocalDate>();
        int registrations=0;
        boolean perfect=false;
        for(var day:new TreeSet<>(activity.keySet()).headSet(today,true)) {
            explicit.add(day);
            int done=0;
            for(var id:activity.get(day)) {
                if(!habitStarts.containsKey(Series.habitOf(id))) continue;
                habitDays.computeIfAbsent(id,key->new ArrayList<>()).add(day);
                done++;
            }
            int registered=habitRegistrations.getOrDefault(day,0);
            if(registrations<100&&registrations+registered>=100) result.add(new Award("habits_100",null,null,day));
            registrations+=registered;
            if(!perfect&&done>0&&done==habitStarts.entrySet().stream()
                .filter(habit->!habit.getValue().isAfter(day)&&isDue.test(habit.getKey(),day)).count()) {
                result.add(new Award("perfect_day",null,null,day));
                perfect=true;
            }
        }
        threshold(result,"first_week",explicit,7);
        threshold(result,"active_days_30",explicit,30);
        var global=crossings(explicit,protections,day->true);
        for(int length:new int[]{7,30,100}) {
            if(global.containsKey(length)) result.add(new Award("streak_"+length,null,null,global.get(length)));
        }
        habitDays.forEach((id,days)->{
            var crossings=crossings(days,protections,day->isDue.test(id,day));
            for(int index=0;index<MILESTONES.length;index++) {
                int length=MILESTONES[index];
                if(crossings.containsKey(length)) result.add(new Award("days_"+length,Series.habitOf(id),PRIZES[index],crossings.get(length)));
            }
        });
        // Q279/Q301: a reactivated series counts its weeks from the first complete week after its restart.
        weeklyDays.forEach((id,days)->{
            String habit=Series.habitOf(id);
            var start=habitStarts.get(habit);
            if(start==null) return;
            var crossings=weeklyCrossings(today,Series.startOf(id,start),days,day->quota.applyAsInt(habit,day));
            for(int index=0;index<WEEKLY_MILESTONES.length;index++) {
                int length=WEEKLY_MILESTONES[index];
                if(crossings.containsKey(length)) result.add(new Award("weeks_"+length,habit,WEEKLY_PRIZES[index],crossings.get(length)));
            }
        });
        var dated=tasks.stream().filter(day->day!=null&&!day.isAfter(today)).sorted().toList();
        long total=dated.size()+tasks.stream().filter(day->day==null).count();
        for(int length:new int[]{100,500}) {
            if(total>=length) result.add(new Award("tasks_"+length,null,null,dated.size()>=length?dated.get(length-1):today));
        }
        return result;
    }

    private static void threshold(List<Award> result,String code,List<LocalDate> days,int length) {
        if(days.size()>=length) result.add(new Award(code,null,null,days.get(length-1)));
    }

    /** A week counts when N is reached; the open week only adds, and a closed week below N or outside the rule breaks. */
    static Map<Integer,LocalDate> weeklyCrossings(LocalDate today,LocalDate start,List<LocalDate> days,java.util.function.ToIntFunction<LocalDate> quota) {
        var crossings=new HashMap<Integer,LocalDate>();
        var done=new TreeSet<>(days);
        var current=today.with(TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY));
        int length=0;
        for(var monday=start.with(TemporalAdjusters.nextOrSame(DayOfWeek.MONDAY));!monday.isAfter(current);monday=monday.plusWeeks(1)) {
            int needed=quota.applyAsInt(monday);
            var sunday=monday.plusDays(6);
            var week=new ArrayList<>(done.subSet(monday,true,sunday.isAfter(today)?today:sunday,true));
            if(needed>0&&week.size()>=needed) crossings.putIfAbsent(++length,week.get(needed-1));
            else if(needed==0||monday.plusDays(6).isBefore(today)) length=0;
        }
        return crossings;
    }

    /** Longest weekly series up to today, in weeks (Q295). */
    static int longestWeekly(LocalDate today,LocalDate start,List<LocalDate> days,java.util.function.ToIntFunction<LocalDate> quota) {
        return weeklyCrossings(today,start,days,quota).keySet().stream().mapToInt(Integer::intValue).max().orElse(0);
    }

    /** Longest daily series of a habit up to today, in due days, joined across protected gaps (Q295). */
    static int longestDaily(LocalDate today,String habit,Map<LocalDate,Set<String>> activity,Set<LocalDate> protections,Predicate<LocalDate> isDue) {
        // Every series of the habit counts for the record; a reactivation never joins them (Q134/Q301).
        var bySeries=new HashMap<String,TreeSet<LocalDate>>();
        activity.forEach((day,series)->{
            if(day.isAfter(today)) return;
            for(var id:series) if(Series.habitOf(id).equals(habit)) bySeries.computeIfAbsent(id,key->new TreeSet<>()).add(day);
        });
        return bySeries.values().stream().mapToInt(days->crossings(new ArrayList<>(days),protections,isDue).keySet().stream()
            .mapToInt(Integer::intValue).max().orElse(0)).max().orElse(0);
    }

    private static Map<Integer,LocalDate> crossings(List<LocalDate> days,Set<LocalDate> protections,Predicate<LocalDate> isDue) {
        var crossings=new HashMap<Integer,LocalDate>();
        LocalDate previous=null;
        int length=0;
        for(var day:days) {
            if(previous!=null) {
                var gap=previous.plusDays(1);
                while(gap.isBefore(day)&&(protections.contains(gap)||!isDue.test(gap))) gap=gap.plusDays(1);
                if(gap.isBefore(day)) length=0;
            }
            crossings.putIfAbsent(++length,day);
            previous=day;
        }
        return crossings;
    }
}
