package dev.ritmo.sync;
import dev.ritmo.shared.*;
import dev.ritmo.shared.Database.TenantTransactions;
import dev.ritmo.identity.Identity;
import dev.ritmo.habits.Habits;
import dev.ritmo.tasks.Tasks;
import dev.ritmo.gamification.Gamification;
import dev.ritmo.gamification.StreakProtections;
import dev.ritmo.gamification.Rewards;
import dev.ritmo.gamification.HabitRecords;
import dev.ritmo.agenda.Agenda;
import dev.ritmo.agenda.AgendaChange;
import dev.ritmo.aiorchestrator.Assistant;
import dev.ritmo.aiorchestrator.AssistantChange;
import org.springframework.context.event.EventListener;
import java.time.Instant;
import java.time.Clock;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.function.BiPredicate;
import java.util.List;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;
import java.util.HashMap;
import java.util.LinkedHashMap;
import org.springframework.stereotype.Service;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.transaction.TransactionDefinition;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ObjectNode;

@Service
public class Sync {
    private final Sql db; private final TenantTransactions transactions; private final TransactionTemplate nested;
    private final Clock clock; private final Cursors cursors; private final Identity identity; private final Habits habits; private final Tasks tasks; private final Gamification xp;
    private final StreakProtections protections; private final Rewards rewards; private final HabitRecords habitRecords; private final Agenda agenda; private final Assistant assistant;
    /** G265/Q345: live snapshots per account (default 3; tests that replay many resyncs in seconds raise it). */
    private final int maxLiveSnapshots;
    public Sync(@Qualifier("domainSql") Sql db,TenantTransactions transactions,PlatformTransactionManager manager,Identity identity,Habits habits,Tasks tasks,Gamification xp,StreakProtections protections,Rewards rewards,HabitRecords habitRecords,Agenda agenda,Assistant assistant,Cursors cursors,Clock clock,
        @org.springframework.beans.factory.annotation.Value("${ritmo.sync.max-live-snapshots:3}") int maxLiveSnapshots) {
        if(maxLiveSnapshots<1||maxLiveSnapshots>100) throw new IllegalStateException("ritmo.sync.max-live-snapshots must be between 1 and 100");
        this.maxLiveSnapshots=maxLiveSnapshots;
        this.clock=clock;this.cursors=cursors;this.db=db;this.transactions=transactions;this.identity=identity;this.habits=habits;this.tasks=tasks;this.xp=xp;
        this.protections=protections;this.rewards=rewards;this.habitRecords=habitRecords;this.agenda=agenda;this.assistant=assistant;
        nested=new TransactionTemplate(manager);nested.setPropagationBehavior(TransactionDefinition.PROPAGATION_NESTED);
    }
    private List<Entity> projections(String user) {
        var all=new ArrayList<Entity>();all.addAll(identity.projections(user));all.addAll(habits.projections(user));all.addAll(tasks.projections(user));all.addAll(xp.projections(user));return all;
    }
    /** Current state of the stored keys of a replayed receipt, reading only the modules those keys belong to. */
    private List<Entity> current(String user,Set<String> keys) {
        var kinds=new HashSet<String>();keys.forEach(key->kinds.add(key.substring(0,key.indexOf(':'))));
        var all=new ArrayList<Entity>();
        if(kinds.contains("profile")) all.addAll(identity.projections(user));
        if(kinds.contains("tombstone")||kinds.stream().anyMatch(kind->kind.startsWith("habit"))) all.addAll(habits.projections(user));
        if(kinds.contains("tombstone")||kinds.contains("task")||kinds.contains("taskSeries")||kinds.contains("tag")) all.addAll(tasks.projections(user));
        if(kinds.stream().anyMatch(kind->kind.startsWith("xp"))) all.addAll(xp.projections(user));
        return all.stream().filter(e->keys.contains(e.key())).toList();
    }
    /**
     * Entities of one accepted revision, in the projection order. Tasks filter in SQL, since an account may hold
     * thousands, and only task commands can change them: each operation has its own revision.
     */
    private List<Entity> changed(String user,String revision,String type) {
        var all=new ArrayList<Entity>();
        java.util.function.Consumer<List<Entity>> add=entities->entities.stream().filter(e->e.value().path("revision").asString().equals(revision)).forEach(all::add);
        add.accept(identity.projections(user));add.accept(habits.projections(user,revision));
        if(Tasks.handles(type)) all.addAll(tasks.projections(user,revision));
        add.accept(xp.projections(user,revision));
        if(Agenda.handles(type)) {add.accept(agenda.selection(user));all.addAll(agenda.events(user,revision));}
        return all;
    }
    private void lock(String user) {
        // Native and web use the same order: account before sync state. Otherwise
        // native onboarding (state -> account UPDATE) can deadlock web authorization.
        identity.lockAccount(user);
        db.execute("insert into sync_account_state(user_id,feed_epoch) values(?::uuid,?::uuid) on conflict do nothing",user,Json.id());
        db.one("select to_jsonb(last_revision) from sync_account_state where user_id=?::uuid for update",user);
    }
    public JsonNode push(String user,String batch,JsonNode body) {return push(user,batch,body,false);}
    public JsonNode push(String user,String batch,JsonNode body,boolean includeRewards) {
        var ids=new HashSet<String>();
        for(var op:body.path("operations")) if(!ids.add(op.path("operationId").asString())) throw new HttpFailure(400,"invalid_request");
        return transactions.run(user,()->{
            lock(user);
            String hash=Json.canonicalHash(body);
            var previous=db.rows("select to_jsonb(encode(payload_hash,'hex')) from sync_batches where user_id=?::uuid and batch_id=?::uuid",user,batch);
            if(!previous.isEmpty()&&!previous.getFirst().asString().equals(hash)) throw new HttpFailure(409,"idempotency_key_conflict");
            if(previous.isEmpty()) db.execute("insert into sync_batches(user_id,batch_id,payload_hash,created_at) values(?::uuid,?::uuid,decode(?,'hex'),now())",user,batch,hash);
            var pending=new LinkedHashMap<String,JsonNode>();
            var completed=new HashMap<String,JsonNode>();
            for(var operation:body.path("operations")) {
                String id=operation.path("operationId").asString();
                if(db.rows("select to_jsonb(operation_id) from sync_operation_receipts where user_id=?::uuid and operation_id=?::uuid",user,id).isEmpty()) pending.put(id,operation);
                else completed.put(id,process(user,operation,Set.of()));
            }
            var ordered=new ArrayList<JsonNode>();var cycles=new HashSet<String>();var visited=new HashSet<String>();
            // At most 50 operations: reachability from each node identifies every member of overlapping cycles.
            for(String id:pending.keySet()) if(reaches(id,id,pending,new HashSet<>())) cycles.add(id);
            for(String id:pending.keySet()) visitDependencies(id,pending,visited,ordered);
            var uncertain=new HashSet<String>();
            completed.forEach((id,result)->{if(result.at("/receipt/error/identityConflict").isObject()) uncertain.add(id);});
            for(var operation:ordered) {
                String id=operation.path("operationId").asString();
                var unresolved=Json.array();
                for(var dependency:operation.path("dependsOn")) if(uncertain.contains(dependency.asString())) unresolved.add(dependency);
                JsonNode outcome;
                if(!unresolved.isEmpty()) {
                    var deferred=Json.object().put("operationId",id).put("status","deferred");
                    deferred.set("missingDependencyIds",unresolved);outcome=deferred;uncertain.add(id);
                } else {
                    String type=operation.at("/command/type").asString();
                    // Q325: the days without a relapse up to now are evaluated before a correction ends their series.
                    if(includeRewards&&type.equals("habit.correctType")) recomputeGamification(user,state(user).path("revision").asLong(),true);
                    outcome=process(user,operation,cycles);
                    if(includeRewards&&outcome.at("/receipt/acceptedRevision").isString()
                        &&(type.equals("habit.mark")||type.equals("habit.addContribution")||type.equals("habit.recordNegative")||type.equals("task.complete")
                        // The series that ends here is evaluated before a reactivation of the same batch replaces it.
                        ||type.equals("habit.patchMetadata")&&operation.at("/command/patch/archivedAt").isString())) {
                        recomputeGamification(user,state(user).path("revision").asLong(),true);
                    }
                    if(outcome.at("/receipt/error/identityConflict").isObject()) uncertain.add(id);
                }
                completed.put(id,outcome);
            }
            var results=Json.array();
            for(var operation:body.path("operations")) results.add(completed.get(operation.path("operationId").asString()));
            var result=Json.object().put("serverTime",clock.instant().toString());result.set("results",results);return result;
        });
    }
    private boolean reaches(String target,String id,Map<String,JsonNode> operations,Set<String> visited) {
        if(!operations.containsKey(id)||!visited.add(id)) return false;
        for(var dependency:operations.get(id).path("dependsOn"))
            if(dependency.asString().equals(target)||reaches(target,dependency.asString(),operations,visited)) return true;
        return false;
    }
    private void visitDependencies(String id,Map<String,JsonNode> operations,Set<String> visited,List<JsonNode> ordered) {
        if(!operations.containsKey(id)||!visited.add(id)) return;
        for(var dependency:operations.get(id).path("dependsOn")) visitDependencies(dependency.asString(),operations,visited,ordered);
        ordered.add(operations.get(id));
    }
    private JsonNode process(String user,JsonNode operation,Set<String> cycles) {
        String id=operation.path("operationId").asString(),hash=Json.canonicalHash(operation);
        var previous=db.rows("""
            select jsonb_build_object('hash',encode(payload_hash,'hex'),'receipt',result,'keys',affected_keys)
            from sync_operation_receipts where user_id=?::uuid and operation_id=?::uuid
            """,user,id);
        if(!previous.isEmpty()) {
            var stored=previous.getFirst();
            if(!stored.path("hash").asString().equals(hash)) return result(conflict(id,hash,"operation",id,stored.path("hash").asString()),false,List.of());
            var keys=new HashSet<String>();stored.path("keys").forEach(k->keys.add(k.asString()));
            return result(withHash(stored.path("receipt"),hash),true,current(user,keys));
        }
        var sequence=db.rows("select jsonb_build_object('id',operation_id,'hash',encode(payload_hash,'hex')) from sync_operation_receipts where user_id=?::uuid and device_id=?::uuid and client_sequence=?::bigint",user,operation.path("deviceId").asString(),operation.path("clientSequence").asString());
        if(!sequence.isEmpty()) return result(conflict(id,hash,"sequence",sequence.getFirst().path("id").asString(),sequence.getFirst().path("hash").asString()),false,List.of());
        if(cycles.contains(id)) {
            var references=new ArrayList<String>();
            for(var dependency:operation.path("dependsOn")) if(cycles.contains(dependency.asString())) references.add(dependency.asString());
            return reject(user,operation,hash,"dependency_cycle",references);
        }
        var missing=Json.array();var rejected=new ArrayList<String>();
        // One query for every parent (up to 4096 per operation), instead of one query per dependency.
        var outcomes=new HashMap<String,String>();
        if(!operation.path("dependsOn").isEmpty()) for(var parent:db.rows("""
            select jsonb_build_object('id',operation_id,'outcome',outcome) from sync_operation_receipts
            where user_id=?::uuid and operation_id in (select value::uuid from jsonb_array_elements_text(?::jsonb))
            """,user,operation.path("dependsOn").toString())) outcomes.put(parent.path("id").asString(),parent.path("outcome").asString());
        for(var dependency:operation.path("dependsOn")) {
            var outcome=outcomes.get(dependency.asString());
            if(outcome==null) missing.add(dependency);
            else if(outcome.equals("rejected")) rejected.add(dependency.asString());
        }
        if(!rejected.isEmpty()) return reject(user,operation,hash,"dependency_rejected",rejected);
        if(!missing.isEmpty()) {var deferred=Json.object().put("operationId",id).put("status","deferred");deferred.set("missingDependencyIds",missing);return deferred;}
        try {
            return nested.execute(status->{
                long current=db.one("select to_jsonb(last_revision) from sync_account_state where user_id=?::uuid",user).asLong();
                String revision=Long.toString(Math.addExact(current,1));
                String type=operation.at("/command/type").asString();
                boolean reconciled=false;
                if(type.equals("profile.setOnboarding")) identity.onboard(user,operation.path("command"),revision);
                else if(type.equals("profile.patch")) identity.patchPreferences(user,operation.path("command"),revision);
                // REQ-IA-004a (G275): the outcome of an assistant proposal; private audit, the receipt carries no projection.
                else if(Assistant.handles(type)) assistant.report(user,operation.path("command"));
                // Q194: a series command that met work of another device (position already generated) is reconciled.
                else if(Agenda.handles(type)) agenda.execute(user,operation,revision);
                else if(Tasks.handles(type)) reconciled=tasks.execute(user,operation,revision,identity.projections(user).getFirst().value().path("timeContext"));
                else habits.execute(user,operation,revision,identity.projections(user).getFirst().value().path("timeContext"));
                var affected=changed(user,revision,type);
                var receipt=Json.object().put("operationId",id).put("status",reconciled?"reconciled":"accepted").put("acceptedRevision",revision).put("operationHash",hash);
                saveReceipt(user,operation,hash,receipt,affected);
                var change=Json.object().put("revision",revision);
                change.set("operationResults",Json.array().add(receipt));change.set("entities",Json.entities(affected));
                db.execute("insert into sync_changes(user_id,revision,committed_at,envelope) values(?::uuid,?::bigint,?::timestamptz,?::jsonb)",user,revision,clock.instant().toString(),change.toString());
                db.execute("update sync_account_state set last_revision=?::bigint where user_id=?::uuid",revision,user);
                return result(receipt,false,affected);
            });
        } catch(BusinessFailure failure) {return reject(user,operation,hash,failure.code);}
        // The savepoint already undid the operation; a constraint it broke is a refusal of this operation only,
        // so the rest of the batch is applied and the device does not retry the same failing push forever.
        catch(org.springframework.dao.DataIntegrityViolationException failure) {
            org.slf4j.LoggerFactory.getLogger(Sync.class).warn("sync_operation_constraint_refused {}",operation.at("/command/type").asString());
            return reject(user,operation,hash,"validation_failed");
        }
    }
    private JsonNode reject(String user,JsonNode operation,String hash,String code) {
        return reject(user,operation,hash,code,List.of());
    }
    private JsonNode reject(String user,JsonNode operation,String hash,String code,List<String> dependencies) {
        var receipt=rejection(operation.path("operationId").asString(),code).put("operationHash",hash);
        var ids=Json.array();dependencies.forEach(ids::add);((ObjectNode)receipt.path("error")).set("dependencyIds",ids);
        saveReceipt(user,operation,hash,receipt,List.of());return result(receipt,false,List.of());
    }

    private ObjectNode withHash(JsonNode receipt,String hash) {
        return ((ObjectNode)receipt.deepCopy()).put("operationHash",hash);
    }
    private ObjectNode conflict(String id,String hash,String kind,String originalId,String originalHash) {
        var receipt=rejection(id,"id_content_conflict").put("operationHash",hash);
        ((ObjectNode)receipt.path("error")).set("identityConflict",Json.object().put("kind",kind)
            .put("originalOperationId",originalId).put("originalOperationHash",originalHash));
        return receipt;
    }
    private ObjectNode rejection(String id,String code) {
        var error=Json.object().put("code",code);error.set("fields",Json.array());error.set("dependencyIds",Json.array());
        var receipt=Json.object().put("operationId",id).put("status","rejected");receipt.set("error",error);return receipt;
    }
    private void saveReceipt(String user,JsonNode operation,String hash,JsonNode receipt,List<Entity> affected) {
        var keys=Json.array();affected.forEach(e->keys.add(e.key()));
        db.execute("""
            insert into sync_operation_receipts(user_id,operation_id,device_id,client_sequence,payload_hash,outcome,accepted_revision,result,affected_keys,processed_at)
            values(?::uuid,?::uuid,?::uuid,?::bigint,decode(?,'hex'),?,?::bigint,?::jsonb,?::jsonb,now())
            """,user,operation.path("operationId").asString(),operation.path("deviceId").asString(),operation.path("clientSequence").asString(),
            hash,receipt.path("status").asString(),receipt.has("acceptedRevision")?receipt.path("acceptedRevision").asString():null,receipt.toString(),keys.toString());
    }
    private JsonNode result(JsonNode receipt,boolean replayed,List<Entity> affected) {
        var result=Json.object().put("replayed",replayed);result.set("receipt",receipt);
        // The complete transaction remains in the feed. Large deletion histories use the existing snapshot path.
        var visible=affected.size()>32?affected.stream().filter(e->e.kind().equals("tombstone")).toList():affected;
        if(!receipt.path("status").asString().equals("rejected")) result.set("projections",Json.entities(visible));
        return result;
    }

    private JsonNode state(String user) {
        return db.one("select jsonb_build_object('revision',last_revision::text,'epoch',feed_epoch,'floor',feed_compacted_through::text) from sync_account_state where user_id=?::uuid",user);
    }
    /** Last committed recomputation per account: same revision and same logical day means nothing new to evaluate. */
    private record Recomputed(long revision,LocalDate day,boolean rewards) {}
    private final Map<String,Recomputed> recomputed=java.util.Collections.synchronizedMap(new LinkedHashMap<>(16,0.75f,true) {
        @Override protected boolean removeEldestEntry(Map.Entry<String,Recomputed> eldest) {return size()>10000;}
    });
    private String recomputeGamification(String user,long high,boolean includeRewards) {
        var time=clock.instant();
        var context=identity.projections(user).getFirst().value().path("timeContext");
        var today=LogicalDay.of(time,context);
        // Every idle pull used to rebuild protections and rewards from the whole history. The plans depend only on the
        // account data (every write takes a revision) and the logical day, so an unchanged pair has nothing to add.
        var last=recomputed.get(user);
        if(last!=null&&last.revision()==high&&last.day().equals(today)&&(last.rewards()||!includeRewards)) return today.minusDays(1).toString();
        var activity=new HashMap<LocalDate,Set<String>>();
        var habitRegistrations=new HashMap<LocalDate,Integer>();
        var habitDue=habits.dueInDailySeries(user,context);
        // Q301: a reactivated habit restarts its series; its days from the restart form a series of their own.
        var restarts=habits.seriesStarts(user);
        BiPredicate<String,LocalDate> due=(series,day)->habitDue.test(dev.ritmo.gamification.Series.habitOf(series),day);
        var quota=habits.weeklyQuota(user);
        var negatives=includeRewards?habits.negativeSeries(user,context):List.<Habits.NegativeSeries>of();
        var weeklyDays=new HashMap<String,List<LocalDate>>();
        for(var day:habits.streakDays(user)) {
            var series=activity.computeIfAbsent(day.day(),key->new HashSet<>());
            if(day.completed()&&due.test(day.habitId(),day.day())) series.add(dev.ritmo.gamification.Series.of(day.habitId(),day.day(),restarts.get(day.habitId())));
            if(day.completed()&&quota.applyAsInt(day.habitId(),day.day())>0)
                weeklyDays.computeIfAbsent(dev.ritmo.gamification.Series.of(day.habitId(),day.day(),restarts.get(day.habitId())),key->new ArrayList<>()).add(day.day());
            series.add("global");
            if(includeRewards) habitRegistrations.merge(day.day(),1,Integer::sum);
        }
        for(var day:tasks.streakDays(user)) activity.computeIfAbsent(day,key->new HashSet<>()).add("global");
        var updates=protections.plan(user,today,activity,due);
        for(int offset=0;offset<updates.size();offset+=32) {
            high=Math.addExact(high,1);
            String revision=Long.toString(high);
            var entities=new ArrayList<Entity>();
            for(var update:updates.subList(offset,Math.min(offset+32,updates.size()))) entities.add(protections.apply(user,update,revision,time));
            publishServerChange(user,revision,time,entities);
        }
        if(includeRewards) {
            var awards=rewards.plan(user,today,habits.habitStarts(user),activity,habitRegistrations,
                tasks.principalCompletionDays(user),protections.activeDays(user),due,weeklyDays,quota,negatives);
            for(int offset=0;offset<awards.size();offset+=16) {
                high=Math.addExact(high,1);
                String revision=Long.toString(high);
                var entities=new ArrayList<Entity>();
                for(var award:awards.subList(offset,Math.min(offset+16,awards.size()))) entities.addAll(rewards.apply(user,award,revision,time));
                publishServerChange(user,revision,time,entities);
            }
            var records=habitRecords.plan(user,today,habits.habitStarts(user),activity,protections.activeDays(user),due,weeklyDays,quota,negatives);
            for(int offset=0;offset<records.size();offset+=32) {
                high=Math.addExact(high,1);
                String revision=Long.toString(high);
                var entities=new ArrayList<Entity>();
                for(var record:records.subList(offset,Math.min(offset+32,records.size()))) entities.add(habitRecords.apply(user,record,revision));
                publishServerChange(user,revision,time,entities);
            }
        }
        // Remembered only once committed: a rolled-back pull (e.g. resync_required) must evaluate again.
        var done=new Recomputed(high,today,includeRewards);
        org.springframework.transaction.support.TransactionSynchronizationManager.registerSynchronization(
            new org.springframework.transaction.support.TransactionSynchronization() {
                @Override public void afterCommit() {recomputed.put(user,done);}
            });
        return today.minusDays(1).toString();
    }
    private void publishServerChange(String user,String revision,Instant time,List<Entity> entities) {
        var change=Json.object().put("revision",revision);
        change.set("operationResults",Json.array());change.set("entities",Json.entities(entities));
        db.execute("insert into sync_changes(user_id,revision,committed_at,envelope) values(?::uuid,?::bigint,?::timestamptz,?::jsonb)",user,revision,time.toString(),change.toString());
        db.execute("update sync_account_state set last_revision=?::bigint where user_id=?::uuid",revision,user);
    }
    /** Spec/12: a change of the Agenda gets the next revision of the account and reaches devices through the feed. */
    @EventListener void agendaChanged(AgendaChange change) {serverChange(change.user(),change.apply());}
    /** Q185: the AI consent changes the profile outside the push; the profile goes alone in a server envelope. */
    @EventListener void assistantChanged(AssistantChange change) {serverChange(change.user(),change.apply());}
    private void serverChange(String user,java.util.function.Function<String,List<Entity>> apply) {
        lock(user);
        long current=db.one("select to_jsonb(last_revision) from sync_account_state where user_id=?::uuid",user).asLong();
        String revision=Long.toString(Math.addExact(current,1));
        var entities=apply.apply(revision);
        if(!entities.isEmpty()) publishServerChange(user,revision,clock.instant(),entities);
    }
    private String pullCursor(String user,String epoch,long after,long high,boolean includeProtections,boolean includeRewards,boolean includeAgenda,String through) {
        var token=Json.object().put("kind","pull").put("user",user).put("epoch",epoch)
            .put("after",Long.toString(after)).put("high",Long.toString(high)).put("issued",clock.instant().toString());
        if(includeProtections) token.put("streakProtections",true);
        if(includeRewards) token.put("achievementRewards",true);
        if(includeAgenda) token.put("agenda",true);
        if(through!=null) token.put("streakProtectionsThrough",through);
        return cursors.seal(token);
    }
    public JsonNode pull(String user,String cursor) {return pull(user,cursor,500);}
    public JsonNode pull(String user,String cursor,int limit) {
        return pull(user,cursor,limit,false);
    }
    public JsonNode pull(String user,String cursor,int limit,boolean includeProtections) {
        return pull(user,cursor,limit,includeProtections,false);
    }
    public JsonNode pull(String user,String cursor,int limit,boolean includeProtections,boolean includeRewards) {
        return pull(user,cursor,limit,includeProtections,includeRewards,false);
    }
    public JsonNode pull(String user,String cursor,int limit,boolean includeProtections,boolean includeRewards,boolean includeAgenda) {
        return pull(user,cursor,limit,includeProtections,includeRewards,includeAgenda,false);
    }
    /**
     * Spec/12 (Q143, Q181): the Agenda stream is opt-in, like the reward stream; a cursor issued without it resyncs.
     * spec/13 §24 (Q185): the profile published alone by the server (AI consent) reaches native clients only; the web
     * contract has no such envelope and does not expose those fields. Such envelopes exist only from the deploy that also
     * raises the minimum app version (Q262), so no native cursor ever skipped one.
     */
    public JsonNode pull(String user,String cursor,int limit,boolean includeProtections,boolean includeRewards,boolean includeAgenda,boolean includeProfile) {
        if(cursor==null) throw new HttpFailure(409,"resync_required");
        var token=cursors.open(cursor,user,"pull");
        return transactions.run(user,()->{
            lock(user);var state=state(user);
            if(!state.path("epoch").asString().equals(token.path("epoch").asString())||
                Instant.parse(token.path("issued").asString()).isBefore(clock.instant().minusSeconds(90L*86400))||
                includeProtections&&!token.path("streakProtections").asBoolean()||
                includeRewards&&!token.path("achievementRewards").asBoolean()||
                includeAgenda&&!token.path("agenda").asBoolean()) throw new HttpFailure(409,"resync_required");
            long after=Long.parseLong(token.path("after").asString()),high=Long.parseLong(token.path("high").asString());
            if(after<Long.parseLong(state.path("floor").asString())) throw new HttpFailure(409,"resync_required");
            String through=includeProtections?token.path("streakProtectionsThrough").asString(null):null;
            if(after==high) {
                if(includeProtections) {
                    through=recomputeGamification(user,state.path("revision").asLong(),includeRewards);
                    state=state(user);
                }
                high=state.path("revision").asLong();
            }
            var rows=db.rows("""
                select c.envelope || jsonb_build_object('operationResults',coalesce(
                (select jsonb_agg(e.value || jsonb_build_object('operationHash',encode(r.payload_hash,'hex')) order by e.ordinality)
                 from jsonb_array_elements(c.envelope->'operationResults') with ordinality e(value,ordinality)
                 join sync_operation_receipts r on r.user_id=c.user_id and r.user_id=?::uuid and r.operation_id=(e.value->>'operationId')::uuid),'[]'::jsonb))
                from sync_changes c where c.user_id=?::uuid and c.revision>?::bigint and c.revision<=?::bigint
                 and ((jsonb_array_length(c.envelope->'operationResults')>0
                     -- A selection made by a device with the Agenda never reaches a client without it.
                     and (?::boolean or coalesce(c.envelope->'entities'->0->>'kind','') not in ('calendarAccount','calendar','calendarEvent')))
                   or (?::boolean and c.envelope->'entities'->0->>'kind'='streakProtection')
                   or (?::boolean and c.envelope->'entities'->0->>'kind' in ('achievement','xpGrant','habitStreak'))
                   or (?::boolean and c.envelope->'entities'->0->>'kind' in ('calendarAccount','calendar','calendarEvent'))
                   or (?::boolean and c.envelope->'entities'->0->>'kind'='profile'))
                 order by c.revision limit ?::int
                """,user,user,Long.toString(after),Long.toString(high),Boolean.toString(includeAgenda),Boolean.toString(includeProtections),
                Boolean.toString(includeRewards),Boolean.toString(includeAgenda),Boolean.toString(includeProfile),Integer.toString(limit));
            if(rows.stream().anyMatch(change->change.path("entities").size()>32)) throw new HttpFailure(409,"resync_required");
            long next=rows.size()<limit?high:Long.parseLong(rows.getLast().path("revision").asString());
            var response=Json.object().put("nextCursor",pullCursor(user,state.path("epoch").asString(),next,high,includeProtections,includeRewards,includeAgenda,through)).put("hasMore",next<high)
                .put("highWaterRevision",Long.toString(high)).put("serverTime",clock.instant().toString());
            if(through!=null) response.put("streakProtectionsThrough",through);
            var changes=Json.array();rows.forEach(changes::add);response.set("changes",changes);return response;
        });
    }
    public JsonNode snapshot(String user) {
        return snapshot(user,false);
    }
    public JsonNode snapshot(String user,boolean includeProtections) {return snapshot(user,includeProtections,false);}
    public JsonNode snapshot(String user,boolean includeProtections,boolean includeRewards) {
        return snapshot(user,includeProtections,includeRewards,false,false);
    }
    public JsonNode snapshot(String user,boolean includeProtections,boolean includeRewards,boolean includeAgenda) {
        return snapshot(user,includeProtections,includeRewards,includeAgenda,false);
    }
    JsonNode webSnapshot(String user) {return snapshot(user,false,false,false,true);}
    private JsonNode snapshot(String user,boolean includeProtections,boolean includeRewards,boolean includeAgenda,boolean legacyWeb) {
        return transactions.run(user,()->{
            lock(user);var state=state(user);
            if(includeProtections) {recomputeGamification(user,state.path("revision").asLong(),includeRewards);state=state(user);}
            // G265/Q345: a valid copy of the same revision and variant is handed out again (with at least half of its
            // 15 minutes left), and an account keeps at most maxLiveSnapshots (3) live copies, so repeated requests cannot fill the disk.
            String variant=(includeProtections?"p":"")+(includeRewards?"r":"")+(includeAgenda?"a":"")+(legacyWeb?"w":"");
            Instant now=clock.instant();
            var reusable=db.rows("""
                select jsonb_build_object('id',id,'expires',(extract(epoch from expires_at)*1000)::bigint,'count',entity_count) from sync_snapshots
                where user_id=?::uuid and high_water_revision=?::bigint and feed_epoch=?::uuid and variant=? and expires_at>?::timestamptz
                order by expires_at desc limit 1
                """,user,state.path("revision").asString(),state.path("epoch").asString(),variant,now.plusSeconds(450).toString());
            if(!reusable.isEmpty()) {
                var copy=reusable.getFirst();
                return Json.object().put("snapshotId",copy.path("id").asString()).put("highWaterRevision",state.path("revision").asString())
                    .put("expiresAt",Instant.ofEpochMilli(copy.path("expires").asLong()).toString()).put("entityCount",copy.path("count").asInt())
                    .put("firstPageCursor",pageCursor(user,copy.path("id").asString(),0,includeProtections,includeRewards,includeAgenda));
            }
            var live=db.one("""
                select jsonb_build_object('count',count(*),'oldest',coalesce((extract(epoch from min(expires_at))*1000)::bigint,0)) from sync_snapshots
                where user_id=?::uuid and expires_at>?::timestamptz
                """,user,now.toString());
            if(live.path("count").asInt()>=maxLiveSnapshots)
                throw new HttpFailure(429,"rate_limited",Math.min(300,Math.max(1,(live.path("oldest").asLong()-now.toEpochMilli()+999)/1000)));
            String id=Json.id(),expires=now.plusSeconds(900).toString();
            var all=projections(user);
            if(legacyWeb) all.removeIf(entity->expandedHabitShape(entity.kind(),entity.value()));
            if(includeProtections) all.addAll(protections.projections(user));
            if(includeRewards) {all.addAll(rewards.projections(user));all.addAll(habitRecords.projections(user));}
            if(includeAgenda) all.addAll(agenda.projections(user));
            all.sort(java.util.Comparator.comparing(Entity::key));
            db.execute("insert into sync_snapshots(user_id,id,high_water_revision,feed_epoch,expires_at,entity_count,variant) values(?::uuid,?::uuid,?::bigint,?::uuid,?::timestamptz,?::int,?)",
                user,id,state.path("revision").asString(),state.path("epoch").asString(),expires,Integer.toString(all.size()),variant);
            // Items go in chunks of 500 per statement instead of one round trip per entity.
            var items=Json.entities(all);
            for(int offset=0;offset<items.size();offset+=500) {
                var chunk=Json.array();
                for(int index=offset;index<Math.min(offset+500,items.size());index++) chunk.add(items.get(index));
                db.execute("""
                    insert into sync_snapshot_items(user_id,snapshot_id,position,entity)
                    select ?::uuid,?::uuid,?::int+(e.ordinality-1)::int,e.value from jsonb_array_elements(?::jsonb) with ordinality e(value,ordinality)
                    """,user,id,Integer.toString(offset),chunk.toString());
            }
            return Json.object().put("snapshotId",id).put("highWaterRevision",state.path("revision").asString())
                .put("expiresAt",expires).put("entityCount",all.size()).put("firstPageCursor",pageCursor(user,id,0,includeProtections,includeRewards,includeAgenda));
        });
    }
    static boolean expandedHabitShape(String kind,JsonNode value) {
        // Q134/Q301: archived or reactivated habits, and the recorded days of a negative one, carry fields the legacy PWA
        // contract does not know.
        return kind.equals("habitRule")||kind.equals("habitContribution")||
            kind.equals("habitDay")&&value.has("status")||
            kind.equals("habit")&&(!value.path("habitType").asString().equals("binary")||
                !value.path("scheduleKind").asString().equals("daily")||value.has("archivedAt")||value.has("seriesStartDayKey"));
    }
    private String pageCursor(String user,String id,int position,boolean includeProtections,boolean includeRewards,boolean includeAgenda) {
        var token=Json.object().put("kind","snapshot").put("user",user).put("snapshot",id).put("position",position)
            .put("streakProtections",includeProtections).put("achievementRewards",includeRewards);
        if(includeAgenda) token.put("agenda",true);
        return cursors.seal(token);
    }
    private JsonNode snapshotState(String user,String id) {
        var rows=db.rows("select jsonb_build_object('revision',high_water_revision::text,'epoch',feed_epoch,'expired',expires_at<=?::timestamptz,'count',entity_count) from sync_snapshots where user_id=?::uuid and id=?::uuid",clock.instant().toString(),user,id);
        if(rows.isEmpty()) throw new HttpFailure(404,"resource_inaccessible");
        if(rows.getFirst().path("expired").asBoolean()) throw new HttpFailure(410,"snapshot_expired");
        return rows.getFirst();
    }
    public JsonNode snapshotPage(String user,String id,String cursor) {
        return snapshotPage(user,id,cursor,false);
    }
    public JsonNode snapshotPage(String user,String id,String cursor,boolean allowProtections) {
        return snapshotPage(user,id,cursor,allowProtections,false);
    }
    public JsonNode snapshotPage(String user,String id,String cursor,boolean allowProtections,boolean allowRewards) {
        return snapshotPage(user,id,cursor,allowProtections,allowRewards,false);
    }
    public JsonNode snapshotPage(String user,String id,String cursor,boolean allowProtections,boolean allowRewards,boolean allowAgenda) {
        var token=cursors.open(cursor,user,"snapshot");
        boolean includeProtections=token.path("streakProtections").asBoolean();
        boolean includeRewards=token.path("achievementRewards").asBoolean();
        boolean includeAgenda=token.path("agenda").asBoolean();
        if(!token.path("snapshot").asString().equals(id)||includeProtections&&!allowProtections||includeRewards&&!allowRewards||includeAgenda&&!allowAgenda) throw new HttpFailure(404,"resource_inaccessible");
        return transactions.run(user,()->{
            lock(user);var state=snapshotState(user,id);int position=token.path("position").asInt();
            var rows=db.rows("select entity from sync_snapshot_items where user_id=?::uuid and snapshot_id=?::uuid and position>=?::int order by position limit 500",user,id,Integer.toString(position));
            boolean complete=position+rows.size()==state.path("count").asInt();
            var response=Json.object().put("snapshotId",id).put("highWaterRevision",state.path("revision").asString()).put("complete",complete);
            var entities=Json.array();rows.forEach(entities::add);response.set("entities",entities);
            if(complete) {
                response.putNull("nextPageCursor");
                long high=Long.parseLong(state.path("revision").asString());response.put("pullCursor",pullCursor(user,state.path("epoch").asString(),high,high,includeProtections,includeRewards,includeAgenda,null));
            } else {response.put("nextPageCursor",pageCursor(user,id,position+rows.size(),includeProtections,includeRewards,includeAgenda));response.putNull("pullCursor");}
            return response;
        });
    }
    public JsonNode receipts(String user,JsonNode request) {
        return transactions.run(user,()->{
            lock(user);String snapshot=request.path("snapshotId").asString();var state=snapshotState(user,snapshot);
            var results=Json.array();long high=Long.parseLong(state.path("revision").asString());
            for(var id:request.path("operationIds")) {
                var rows=db.rows("select result || jsonb_build_object('operationHash',encode(payload_hash,'hex')) from sync_operation_receipts where user_id=?::uuid and operation_id=?::uuid and (outcome='rejected' or accepted_revision<=?::bigint)",user,id.asString(),Long.toString(high));
                results.add(rows.isEmpty()?Json.object().put("operationId",id.asString()).put("status","notProcessedAtH"):rows.getFirst());
            }
            var response=Json.object().put("snapshotId",snapshot).put("highWaterRevision",Long.toString(high));response.set("results",results);return response;
        });
    }
}
