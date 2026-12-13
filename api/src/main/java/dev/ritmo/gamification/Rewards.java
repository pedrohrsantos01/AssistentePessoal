package dev.ritmo.gamification;

import dev.ritmo.shared.Entity;
import dev.ritmo.shared.Json;
import dev.ritmo.shared.Sql;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.LocalDate;
import java.util.function.BiPredicate;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.stereotype.Service;

@Service
public class Rewards {
    private static final String ACHIEVEMENT="""
        jsonb_build_object('achievementId',id,'code',code,'dayKey',day_key,'unlockedAt',
        to_char(unlocked_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),'revision',revision::text)
        """;
    private static final String GRANT="""
        jsonb_build_object('grantId',id,'sourceType',source_type,'sourceId',source_id,'amount',amount,'dayKey',day_key,
        'module',module,'budgetCost',budget_cost,'active',active,'revision',revision::text)
        """;
    private final Sql db;

    Rewards(@Qualifier("domainSql") Sql db) {this.db=db;}
    public record Grant(String sourceId,String code,boolean milestone,int amount,LocalDate day) {}

    /** Planning and applying run under the same account lock as sync revisions. */
    public List<Grant> plan(String user,LocalDate today,Map<String,LocalDate> starts,
        Map<LocalDate,Set<String>> activity,Map<LocalDate,Integer> habitRegistrations,List<LocalDate> tasks,Set<LocalDate> protections,BiPredicate<String,LocalDate> isDue,
        Map<String,List<LocalDate>> weeklyDays,java.util.function.ToIntBiFunction<String,LocalDate> weeklyQuota,
        List<dev.ritmo.habits.Habits.NegativeSeries> negatives) {
        var eligible=RewardPolicy.evaluate(today,starts,activity,habitRegistrations,tasks,protections,isDue,weeklyDays,weeklyQuota,negatives);
        if(eligible.isEmpty()) return List.of();
        var catalog=new HashMap<String,Integer>();
        db.rows("""
            select jsonb_build_object('code',a.code,'amount',a.xp_reward) from achievements a
            where not exists(select 1 from user_achievements u where u.user_id=?::uuid and u.code=a.code)
            """,user).forEach(row->catalog.put(row.path("code").asString(),row.path("amount").asInt()));
        var paid=db.rows("select to_jsonb(source_id) from xp_events where user_id=?::uuid and source_type='streak_milestone'",user)
            .stream().map(row->row.asString()).collect(java.util.stream.Collectors.toCollection(java.util.HashSet::new));
        var additions=new ArrayList<Grant>();
        for(var award:eligible) {
            if(award.habitId()==null) {
                var amount=catalog.get(award.code());
                if(amount!=null) additions.add(new Grant(Json.id(),award.code(),false,amount,award.day()));
            } else {
                var logicalSource=UUID.nameUUIDFromBytes(("ritmo:milestone:"+award.habitId()+":"+award.code()).getBytes(StandardCharsets.UTF_8)).toString();
                // Paid once per habit in its life (Q119): a later series never pays the same milestone again.
                if(paid.add(logicalSource)) additions.add(new Grant(logicalSource,award.code(),true,award.amount(),award.day()));
            }
        }
        additions.sort(java.util.Comparator.comparing(Grant::day).thenComparing(Grant::code).thenComparing(Grant::sourceId));
        return additions;
    }

    public List<Entity> apply(String user,Grant grant,String revision,Instant now) {
        String id=Json.id();
        var xp=db.one("""
            insert into xp_events(user_id,id,source_type,source_id,amount,day_key,module,budget_cost,active,revision)
            values(?::uuid,?::uuid,?,?::uuid,?::int,?::date,'achievements',0,true,?::bigint)
            returning %s
            """.formatted(GRANT),user,id,grant.milestone()?"streak_milestone":"achievement",grant.sourceId(),
            Integer.toString(grant.amount()),grant.day().toString(),revision);
        var result=new ArrayList<Entity>();
        if(!grant.milestone()) {
            var row=db.one("""
                insert into user_achievements(user_id,id,code,unlocked_at,day_key,xp_event_id,revision)
                values(?::uuid,?::uuid,?,?::timestamptz,?::date,?::uuid,?::bigint) returning %s
                """.formatted(ACHIEVEMENT),user,grant.sourceId(),grant.code(),now.toString(),grant.day().toString(),id,revision);
            result.add(new Entity("achievement",row));
        }
        result.add(new Entity("xpGrant",xp));
        return result;
    }

    public List<Entity> projections(String user) {
        var entities=new ArrayList<Entity>();
        db.rows("select "+ACHIEVEMENT+" from user_achievements where user_id=?::uuid",user)
            .forEach(value->entities.add(new Entity("achievement",value)));
        db.rows("select "+GRANT+" from xp_events where user_id=?::uuid and module='achievements'",user)
            .forEach(value->entities.add(new Entity("xpGrant",value)));
        return entities;
    }
}
