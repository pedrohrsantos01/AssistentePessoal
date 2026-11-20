package dev.ritmo.tasks.domain;

import java.time.DateTimeException;
import java.time.DayOfWeek;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.time.format.DateTimeParseException;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.OptionalInt;
import java.util.Set;
import java.util.TreeSet;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Pure recurrence engine for task series (REQ-TAR-005/005a, Q105, Q198, Q208).
 * Mirrors app/src/features/tasks/domain/rrule.ts; both run contracts/primeiro-marco/rrule-fixtures.json.
 */
public final class Recurrence {
    private Recurrence() {}

    public enum Frequency { DAILY, WEEKLY, MONTHLY }

    /** {@code count} and {@code until} are null when absent; at most one is present. */
    public record Rule(Frequency freq, int interval, List<DayOfWeek> byDay, List<Integer> byMonthDay, Integer count, LocalDate until) {
        public Rule {
            byDay=List.copyOf(byDay);
            byMonthDay=List.copyOf(byMonthDay);
        }
    }

    public record Occurrence(int position, LocalDate date) {}

    public static final class RecurrenceException extends IllegalArgumentException {
        private final String code;
        RecurrenceException(String code) { super(code); this.code=code; }
        public String code() { return code; }
    }

    private static final List<String> WEEKDAYS=List.of("MO","TU","WE","TH","FR","SA","SU");
    private static final Set<String> KEYS=Set.of("FREQ","INTERVAL","BYDAY","BYMONTHDAY","COUNT","UNTIL","WKST");
    private static final LocalDate LAST_DAY=LocalDate.of(9999,12,31);
    private static final Pattern POSITIVE=Pattern.compile("[1-9][0-9]{0,9}");
    private static final Pattern MONTH_DAY=Pattern.compile("[1-9][0-9]?");
    private static final Pattern UNTIL=Pattern.compile("([0-9]{4})([0-9]{2})([0-9]{2})");
    private static final Pattern DATE=Pattern.compile("([0-9]{4})-([0-9]{2})-([0-9]{2})");
    private static final Pattern TIME=Pattern.compile("([01][0-9]|2[0-3]):([0-5][0-9])(?::([0-5][0-9]))?");
    private static final Pattern INSTANT=Pattern.compile("[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(?:\\.[0-9]{1,3})?Z");

    private static RecurrenceException invalid() { return new RecurrenceException("validation_failed"); }

    private static int positiveInt(String text) {
        if(!POSITIVE.matcher(text).matches()) throw invalid();
        long value=Long.parseLong(text);
        if(value>Integer.MAX_VALUE) throw invalid();
        return (int) value;
    }

    private static List<String> list(String text) {
        List<String> items=List.of(text.split(",",-1));
        if(items.stream().anyMatch(String::isEmpty)||Set.copyOf(items).size()!=items.size()) throw invalid();
        return items;
    }

    private static LocalDate civil(String year,String month,String day) {
        try {
            LocalDate date=LocalDate.of(Integer.parseInt(year),Integer.parseInt(month),Integer.parseInt(day));
            if(date.getYear()<1) throw invalid();
            return date;
        } catch(DateTimeException e) { throw invalid(); }
    }

    /** Strict civil date {@code YYYY-MM-DD}, years 0001–9999. */
    public static LocalDate civilDate(String text) {
        Matcher match=DATE.matcher(text);
        if(!match.matches()) throw invalid();
        return civil(match.group(1),match.group(2),match.group(3));
    }

    /** Local due time {@code HH:MM} or {@code HH:MM:SS}. */
    public static LocalTime localTime(String text) {
        Matcher match=TIME.matcher(text);
        if(!match.matches()) throw invalid();
        return LocalTime.of(Integer.parseInt(match.group(1)),Integer.parseInt(match.group(2)),match.group(3)==null?0:Integer.parseInt(match.group(3)));
    }

    public static ZoneId zone(String text) {
        try { return ZoneId.of(text); }
        catch(DateTimeException e) { throw invalid(); }
    }

    public static Instant instant(String text) {
        if(!INSTANT.matcher(text).matches()) throw invalid();
        try { return Instant.parse(text); }
        catch(DateTimeParseException e) { throw invalid(); }
    }

    public static Rule parse(String text) {
        Map<String,String> parts=new LinkedHashMap<>();
        for(String part:text.split(";",-1)) {
            int separator=part.indexOf('=');
            if(separator<=0) throw invalid();
            String key=part.substring(0,separator);
            if(!KEYS.contains(key)||parts.containsKey(key)) throw invalid();
            parts.put(key,part.substring(separator+1));
        }
        Frequency freq=switch(parts.getOrDefault("FREQ","")) {
            case "DAILY" -> Frequency.DAILY;
            case "WEEKLY" -> Frequency.WEEKLY;
            case "MONTHLY" -> Frequency.MONTHLY;
            default -> throw invalid();
        };
        String wkst=parts.get("WKST");
        if(wkst!=null&&!wkst.equals("MO")) throw invalid();
        int interval=parts.containsKey("INTERVAL")?positiveInt(parts.get("INTERVAL")):1;
        String byDayText=parts.get("BYDAY"),byMonthDayText=parts.get("BYMONTHDAY");
        if(byDayText!=null&&freq!=Frequency.WEEKLY) throw invalid();
        if(byMonthDayText!=null&&freq!=Frequency.MONTHLY) throw invalid();
        TreeSet<DayOfWeek> byDay=new TreeSet<>();
        if(byDayText!=null) for(String item:list(byDayText)) {
            int index=WEEKDAYS.indexOf(item);
            if(index<0) throw invalid();
            byDay.add(DayOfWeek.of(index+1));
        }
        TreeSet<Integer> byMonthDay=new TreeSet<>();
        if(byMonthDayText!=null) for(String item:list(byMonthDayText)) {
            if(!MONTH_DAY.matcher(item).matches()||Integer.parseInt(item)>31) throw invalid();
            byMonthDay.add(Integer.parseInt(item));
        }
        String countText=parts.get("COUNT"),untilText=parts.get("UNTIL");
        if(countText!=null&&untilText!=null) throw invalid();
        Integer count=countText==null?null:positiveInt(countText);
        LocalDate until=null;
        if(untilText!=null) {
            Matcher match=UNTIL.matcher(untilText);
            if(!match.matches()) throw invalid();
            until=civil(match.group(1),match.group(2),match.group(3));
        }
        return new Rule(freq,interval,new ArrayList<>(byDay),new ArrayList<>(byMonthDay),count,until);
    }

    public static String format(Rule rule) {
        List<String> parts=new ArrayList<>();
        parts.add("FREQ="+rule.freq().name());
        if(rule.interval()!=1) parts.add("INTERVAL="+rule.interval());
        if(!rule.byDay().isEmpty()) parts.add("BYDAY="+String.join(",",rule.byDay().stream().map(day->WEEKDAYS.get(day.getValue()-1)).toList()));
        if(!rule.byMonthDay().isEmpty()) parts.add("BYMONTHDAY="+String.join(",",rule.byMonthDay().stream().map(String::valueOf).toList()));
        if(rule.count()!=null) parts.add("COUNT="+rule.count());
        if(rule.until()!=null) parts.add("UNTIL="+rule.until().toString().replace("-",""));
        return String.join(";",parts);
    }

    @FunctionalInterface
    private interface Visitor { boolean stop(int position, LocalDate day); }

    /**
     * Visits positions 1..COUNT in order, bounded by UNTIL and 9999-12-31. Q222 (16/11/2026): position 1 is the first
     * date on or after the anchor that matches the rule, which is the anchor itself when it matches.
     */
    private static void walk(LocalDate anchor, Rule rule, Visitor visitor) {
        if(rule.until()!=null&&rule.until().isBefore(anchor)) throw invalid();
        LocalDate limit=rule.until()==null?LAST_DAY:rule.until();
        int[] position={0};
        Visitor counted=(ignored,day)->{
            position[0]+=1;
            if(rule.count()!=null&&position[0]>rule.count()) return true;
            return visitor.stop(position[0],day);
        };
        switch(rule.freq()) {
            case DAILY -> {
                for(long step=0;;step+=rule.interval()) {
                    if(ChronoUnit.DAYS.between(anchor,limit)<step) return;
                    if(counted.stop(0,anchor.plusDays(step))) return;
                }
            }
            case WEEKLY -> {
                List<Integer> offsets=rule.byDay().isEmpty()?List.of(anchor.getDayOfWeek().getValue()-1):rule.byDay().stream().map(day->day.getValue()-1).toList();
                LocalDate firstMonday=anchor.minusDays(anchor.getDayOfWeek().getValue()-1);
                for(long weeks=0;;weeks+=rule.interval()) {
                    if(ChronoUnit.WEEKS.between(firstMonday,limit)<weeks) return;
                    LocalDate monday=firstMonday.plusWeeks(weeks);
                    for(int offset:offsets) {
                        LocalDate day=monday.plusDays(offset);
                        if(day.isAfter(limit)) return;
                        if(!day.isBefore(anchor)&&counted.stop(0,day)) return;
                    }
                }
            }
            case MONTHLY -> {
                // BYMONTHDAY (or the anchor's day) clamped to the month's last day, never skipping a month.
                List<Integer> monthDays=rule.byMonthDay().isEmpty()?List.of(anchor.getDayOfMonth()):rule.byMonthDay();
                LocalDate firstMonth=anchor.withDayOfMonth(1);
                for(long months=0;;months+=rule.interval()) {
                    if(ChronoUnit.MONTHS.between(firstMonth,LAST_DAY)<months) return;
                    LocalDate month=firstMonth.plusMonths(months);
                    TreeSet<Integer> clamped=new TreeSet<>();
                    for(int monthDay:monthDays) clamped.add(Math.min(monthDay,month.lengthOfMonth()));
                    for(int monthDay:clamped) {
                        LocalDate day=month.withDayOfMonth(monthDay);
                        if(day.isAfter(limit)) return;
                        if(!day.isBefore(anchor)&&counted.stop(0,day)) return;
                    }
                }
            }
        }
    }

    private static void requirePosition(int position) { if(position<1) throw invalid(); }

    public static Optional<LocalDate> dateOf(LocalDate anchor, Rule rule, int position) {
        requirePosition(position);
        LocalDate[] found={null};
        walk(anchor,rule,(current,day)->{
            if(current!=position) return false;
            found[0]=day;
            return true;
        });
        return Optional.ofNullable(found[0]);
    }

    public static OptionalInt positionOf(LocalDate anchor, Rule rule, LocalDate date) {
        int[] found={0};
        walk(anchor,rule,(position,day)->{
            if(day.equals(date)) found[0]=position;
            return !day.isBefore(date);
        });
        return found[0]==0?OptionalInt.empty():OptionalInt.of(found[0]);
    }

    /**
     * Next occurrence after completing or skipping {@code scheduledPosition} (edge cases 2, 3, 15).
     * Counts from the scheduled position, never from the completion date. Positions whose civil date
     * is before {@code civilToday} are skipped and consume COUNT (REQ-TAR-005a, Q198).
     * Empty when the series has no further eligible position.
     */
    public static Optional<Occurrence> next(LocalDate anchor, Rule rule, int scheduledPosition, LocalDate civilToday) {
        requirePosition(scheduledPosition);
        boolean[] reached={false};
        Occurrence[] found={null};
        walk(anchor,rule,(position,day)->{
            if(position==scheduledPosition) reached[0]=true;
            else if(position>scheduledPosition&&!day.isBefore(civilToday)) {
                found[0]=new Occurrence(position,day);
                return true;
            }
            return false;
        });
        if(!reached[0]) throw invalid();
        return Optional.ofNullable(found[0]);
    }

    /** Q105: the series anchors on the due civil date, or on today when the task had no due date. */
    public static LocalDate anchorFor(LocalDate dueDate, Instant dueAt, ZoneId zone, LocalDate civilToday) {
        if(dueDate!=null&&dueAt!=null) throw invalid();
        if(dueDate!=null) return dueDate;
        if(dueAt==null) return civilToday;
        return LocalDate.ofInstant(dueAt,zone);
    }

    /**
     * Due instant for a series' local due time on a civil date, in the profile timezone.
     * Same convention as the logical day (spec/04): a repeated hour uses its first occurrence,
     * a nonexistent hour the first valid instant after the gap.
     */
    public static Instant dueAt(LocalDate date, LocalTime time, ZoneId zone) {
        LocalDateTime local=LocalDateTime.of(date,time);
        List<ZoneOffset> offsets=zone.getRules().getValidOffsets(local);
        if(offsets.isEmpty()) return zone.getRules().getTransition(local).getInstant();
        return offsets.stream().map(local::toInstant).min(Instant::compareTo).orElseThrow();
    }
}
