package dev.ritmo.gamification;

import dev.ritmo.shared.Entity;
import dev.ritmo.shared.Json;
import dev.ritmo.shared.Sql;
import java.time.Instant;
import java.time.LocalDate;
import java.util.function.BiPredicate;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.stereotype.Service;

@Service
public class StreakProtections {
    private static final String PROJECTION="""
        jsonb_build_object('protectionId',id,'dayKey',day_key,'releasedAt',
        to_char(released_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),'revision',revision::text)
        """;
    private final Sql db;
    public record Adjustment(LocalDate day,boolean active) {}

    StreakProtections(@Qualifier("domainSql") Sql db) {this.db=db;}

    /** The sync account lock covers planning, applying, and publishing these adjustments. */
    public List<Adjustment> plan(String user,LocalDate today,Map<LocalDate,Set<String>> activity,BiPredicate<String,LocalDate> isDue) {
        var active=activeDays(user);
        var desired=StreakProtectionPolicy.plan(today,activity,active,isDue);
        var changes=new ArrayList<Adjustment>();
        active.stream().filter(day->!desired.contains(day)).sorted().forEach(day->changes.add(new Adjustment(day,false)));
        desired.stream().filter(day->!active.contains(day)).sorted().forEach(day->changes.add(new Adjustment(day,true)));
        return changes;
    }

    public Set<LocalDate> activeDays(String user) {
        return db.rows("select to_jsonb(day_key) from streak_protections where user_id=?::uuid and released_at is null",user)
            .stream().map(value->LocalDate.parse(value.asString())).collect(Collectors.toSet());
    }

    public Entity apply(String user,Adjustment adjustment,String revision,Instant now) {
        var value=db.one("""
            insert into streak_protections(user_id,id,day_key,created_at,released_at,revision)
            values(?::uuid,?::uuid,?::date,?::timestamptz,?::timestamptz,?::bigint)
            on conflict(user_id,day_key) do update set released_at=excluded.released_at,revision=excluded.revision
            returning %s
            """.formatted(PROJECTION),user,Json.id(),adjustment.day().toString(),now.toString(),adjustment.active()?null:now.toString(),revision);
        return new Entity("streakProtection",value);
    }

    public List<Entity> projections(String user) {
        return db.rows("select "+PROJECTION+" from streak_protections where user_id=?::uuid and released_at is null",user)
            .stream().map(value->new Entity("streakProtection",value)).toList();
    }
}
