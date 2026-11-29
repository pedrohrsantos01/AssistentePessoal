package dev.ritmo.gamification;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;

final class RewardPolicy {
    private static final int[] MILESTONES={7,30,100,365};
    private static final int[] PRIZES={50,200,500,2000};

    record Award(String code,String habitId,Integer amount,LocalDate day) {}

    private RewardPolicy() {}

    static List<Award> evaluate(LocalDate today, Map<String,LocalDate> habitStarts,
        Map<LocalDate,Set<String>> activity, Map<LocalDate,Integer> habitRegistrations,List<LocalDate> tasks, Set<LocalDate> protections) {
        var result=new ArrayList<Award>();
        var habitDays=new HashMap<String,List<LocalDate>>();
        var explicit=new ArrayList<LocalDate>();
        var starts=habitStarts.values().stream().sorted().toList();
        int due=0,registrations=0;
        boolean perfect=false;
        for(var day:new TreeSet<>(activity.keySet()).headSet(today,true)) {
            explicit.add(day);
            while(due<starts.size()&&!starts.get(due).isAfter(day)) due++;
            int done=0;
            for(var id:activity.get(day)) {
                if(!habitStarts.containsKey(id)) continue;
                habitDays.computeIfAbsent(id,key->new ArrayList<>()).add(day);
                done++;
            }
            int registered=habitRegistrations.getOrDefault(day,0);
            if(registrations<100&&registrations+registered>=100) result.add(new Award("habits_100",null,null,day));
            registrations+=registered;
            if(!perfect&&done>0&&done==due) {
                result.add(new Award("perfect_day",null,null,day));
                perfect=true;
            }
        }
        threshold(result,"first_week",explicit,7);
        threshold(result,"active_days_30",explicit,30);
        var global=crossings(explicit,protections);
        for(int length:new int[]{7,30,100}) {
            if(global.containsKey(length)) result.add(new Award("streak_"+length,null,null,global.get(length)));
        }
        habitDays.forEach((id,days)->{
            var crossings=crossings(days,protections);
            for(int index=0;index<MILESTONES.length;index++) {
                int length=MILESTONES[index];
                if(crossings.containsKey(length)) result.add(new Award("days_"+length,id,PRIZES[index],crossings.get(length)));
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

    private static Map<Integer,LocalDate> crossings(List<LocalDate> days,Set<LocalDate> protections) {
        var crossings=new HashMap<Integer,LocalDate>();
        LocalDate previous=null;
        int length=0;
        for(var day:days) {
            if(previous!=null) {
                var gap=previous.plusDays(1);
                while(gap.isBefore(day)&&protections.contains(gap)) gap=gap.plusDays(1);
                if(gap.isBefore(day)) length=0;
            }
            crossings.putIfAbsent(++length,day);
            previous=day;
        }
        return crossings;
    }
}
