package dev.ritmo;

import dev.ritmo.shared.Json;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.sql.DriverManager;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.boot.builder.SpringApplicationBuilder;
import org.springframework.context.ConfigurableApplicationContext;
import org.testcontainers.postgresql.PostgreSQLContainer;
import tools.jackson.databind.JsonNode;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** V7 applies over V1-V6 and keeps receipts accepted before it replayable with the new xpBudget key. */
class TasksMigrationTests {
    record Api(ConfigurableApplicationContext context,String origin) implements AutoCloseable {
        @Override public void close() {context.close();}
    }
    Api start(PostgreSQLContainer db,Map<String,String> overrides) {
        var settings=new LinkedHashMap<String,String>();
        settings.put("server.port","0");settings.put("server.address","127.0.0.1");
        settings.put("logging.level.root","ERROR");settings.put("spring.main.banner-mode","off");
        settings.put("ritmo.sync-retention.enabled","false");
        settings.put("spring.datasource.url",db.getJdbcUrl());settings.put("spring.datasource.username","ritmo_domain");settings.put("spring.datasource.password","test-domain");
        settings.put("spring.flyway.url",db.getJdbcUrl());settings.put("spring.flyway.user",db.getUsername());settings.put("spring.flyway.password",db.getPassword());
        settings.put("ritmo.identity.url",db.getJdbcUrl());settings.put("ritmo.identity.username","ritmo_identity");settings.put("ritmo.identity.password","test-identity");
        settings.put("ritmo.signing-key",Base64.getEncoder().encodeToString(new byte[32]));
        settings.put("ritmo.recovery.origin","https://api.example.test");settings.put("ritmo.recovery.from","no-reply@example.test");
        settings.putAll(overrides);
        var context=new SpringApplicationBuilder(RitmoApplication.class).run(settings.entrySet().stream().map(e->"--"+e.getKey()+"="+e.getValue()).toArray(String[]::new));
        return new Api(context,"http://127.0.0.1:"+context.getEnvironment().getRequiredProperty("local.server.port",Integer.class));
    }
    JsonNode post(Api api,String path,String token,String body) throws Exception {
        var request=HttpRequest.newBuilder(URI.create(api.origin()+"/api/v1/"+path)).timeout(java.time.Duration.ofSeconds(15))
            .header("Content-Type","application/json").header("X-Ritmo-Protocol","m1.1").header("X-App-Version","0.1.0").header("Idempotency-Key",Json.id());
        if(token!=null) request.header("Authorization","Bearer "+token);
        var response=HttpClient.newHttpClient().send(request.POST(HttpRequest.BodyPublishers.ofString(body)).build(),HttpResponse.BodyHandlers.ofString());
        assertThat(response.statusCode()).as(response.body()).isIn(200,201);return Json.read(response.body());
    }

    @Test void receiptsAcceptedBeforeV7StillReplayTheirBudgetAndHabitDataIsPreserved() throws Exception {
        try(var db=new PostgreSQLContainer("postgres@sha256:5a5a84b19854a9ffaa54082c166ff4ec27473a361e496e5ea167f298f2da9722")) {
            db.start();
            try(var connection=DriverManager.getConnection(db.getJdbcUrl(),db.getUsername(),db.getPassword());var statement=connection.createStatement()) {
                statement.execute("CREATE ROLE ritmo_domain LOGIN PASSWORD 'test-domain'; CREATE ROLE ritmo_identity LOGIN PASSWORD 'test-identity';");
            }
            String habit=Json.id(),markId=Json.id(),markBody,token,user;
            try(var api=start(db,Map.of("spring.flyway.target","6"));
                var fixture=DriverManager.getConnection(db.getJdbcUrl(),db.getUsername(),db.getPassword())) {
                PredecessorHabitShape.allowCurrentProducer(fixture);
                PredecessorProfileShape.install(db);
                var session=post(api,"auth/register",null,"{\"email\":\"v7"+Json.id()+"@example.test\",\"password\":\"fixture-password\",\"displayName\":\"Pessoa\",\"deviceId\":\"01996300-0000-7000-8000-000000000002\"}");
                token=session.path("accessToken").asString();user=session.path("accountId").asString();
                post(api,"sync/push",token,"""
                    {"operations":[{"operationId":"%s","deviceId":"01996300-0000-7000-8000-000000000002","clientSequence":1,"occurredAt":"2026-09-25T13:00:00Z","dependsOn":[],
                    "command":{"type":"habit.create","habitId":"%s","title":"Caminhar","habitType":"binary","scheduleKind":"daily","startDayKey":"2026-09-25",
                    "timeContext":{"timezone":"America/Sao_Paulo","dayStartHour":4},"iconKey":null,"colorToken":null,"sortOrder":0}}]}
                    """.formatted(Json.id(),habit));
                markBody="""
                    {"operations":[{"operationId":"%s","deviceId":"01996300-0000-7000-8000-000000000002","clientSequence":2,"occurredAt":"2026-09-25T13:00:00Z","dependsOn":[],
                    "command":{"type":"habit.mark","habitId":"%s","dayKey":"2026-09-25","timeContext":{"timezone":"America/Sao_Paulo","dayStartHour":4},"observedUndoIds":[]}}]}
                    """.formatted(markId,habit);
                post(api,"sync/push",token,markBody);
            }
            PredecessorProfileShape.remove(db);
            try(var connection=DriverManager.getConnection(db.getJdbcUrl(),db.getUsername(),db.getPassword());var statement=connection.createStatement()) {
                PredecessorHabitShape.restore(connection,user);
                try(var rows=statement.executeQuery("select max(version) from flyway_schema_history where success")) {rows.next();assertThat(rows.getString(1)).isEqualTo("6");}
                // Receipts written by the M1 server stored the budget key without the module.
                statement.execute("""
                    update sync_operation_receipts set affected_keys=(select jsonb_agg(to_jsonb(regexp_replace(k,'^(xpBudget:[0-9-]+):habits$','\\1')) order by o)
                    from jsonb_array_elements_text(affected_keys) with ordinality t(k,o)) where jsonb_array_length(affected_keys)>0
                    """);
                try(var rows=statement.executeQuery("select count(*) from sync_operation_receipts where affected_keys @> '[\"xpBudget:2026-09-25\"]'")) {rows.next();assertThat(rows.getInt(1)).isEqualTo(1);}
            }
            try(var api=start(db,Map.of())) {
                var replay=post(api,"sync/push",token,markBody).at("/results/0");
                assertThat(replay.path("replayed").asBoolean()).isTrue();
                var kinds=new java.util.ArrayList<String>();replay.path("projections").forEach(e->kinds.add(e.path("kind").asString()));
                assertThat(kinds).contains("habitDay","xpGrant","xpDecision","xpBudget","xpTransition");
                for(var entity:replay.path("projections")) if(entity.path("kind").asString().equals("xpGrant")) {
                    assertThat(entity.at("/value/sourceType").asString()).isEqualTo("habit_log");
                    assertThat(entity.at("/value/sourceId").asString()).isEqualTo(entity.at("/value/habitDayId").asString());
                }
                var snapshot=post(api,"sync/snapshots",token,"{}");
                assertThat(snapshot.path("entityCount").asInt()).isEqualTo(7);
            }
            try(var connection=DriverManager.getConnection(db.getJdbcUrl(),db.getUsername(),db.getPassword());var statement=connection.createStatement()) {
                try(var rows=statement.executeQuery("select string_agg(version,',' order by installed_rank) from flyway_schema_history where success and installed_rank>(select installed_rank from flyway_schema_history where version='6')")) {rows.next();assertThat(rows.getString(1)).isEqualTo("7,7.1,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26,27,28,29,30,31,32,33,34,35,36,37,38");}
                try(var rows=statement.executeQuery("select count(*) from sync_operation_receipts where affected_keys @> '[\"xpBudget:2026-09-25:habits\"]'")) {rows.next();assertThat(rows.getInt(1)).isEqualTo(1);}
                try(var rows=statement.executeQuery("select count(*) from xp_events where active")) {rows.next();assertThat(rows.getInt(1)).isEqualTo(1);}
                try(var rows=statement.executeQuery("select relforcerowsecurity from pg_class where relname='sync_operation_receipts'")) {rows.next();assertThat(rows.getBoolean(1)).isTrue();}
            }
            try(var connection=DriverManager.getConnection(db.getJdbcUrl(),db.getUsername(),db.getPassword());
                var query=connection.prepareStatement("""
                    select h.reminder_times::text,f.source from habits h
                    join habit_day_states d on d.user_id=h.user_id and d.habit_id=h.id
                    join habit_binary_facts f on f.user_id=d.user_id and f.habit_day_id=d.id
                    where h.user_id=?::uuid and h.id=?::uuid and f.operation_id=?::uuid
                    """)) {
                query.setString(1,user);query.setString(2,habit);query.setString(3,markId);
                try(var rows=query.executeQuery()) {
                    assertThat(rows.next()).isTrue();
                    assertThat(rows.getString(1)).isEqualTo("{}");
                    assertThat(rows.getString(2)).isEqualTo("manual");
                }
            }
        }
    }

    @Test void streakMigrationKeepsOnlyTheDayProvenByTheOriginalGrantRevision() throws Exception {
        try(var db=new PostgreSQLContainer("postgres@sha256:5a5a84b19854a9ffaa54082c166ff4ec27473a361e496e5ea167f298f2da9722")) {
            db.start();
            try(var connection=DriverManager.getConnection(db.getJdbcUrl(),db.getUsername(),db.getPassword());var statement=connection.createStatement()) {
                statement.execute("create role ritmo_domain; create role ritmo_identity;");
                var config=org.flywaydb.core.Flyway.configure().dataSource(db.getJdbcUrl(),db.getUsername(),db.getPassword());
                config.target("9").load().migrate();
                String user=Json.id(),proven=Json.id(),later=Json.id(),unknown=Json.id(),grant=Json.id(),otherGrant=Json.id();
                statement.execute("""
                    insert into users(id,email,email_key,password_hash,display_name,timezone,created_at,updated_at)
                    values('%1$s','fixture@example.test','fixture@example.test','synthetic','Pessoa','UTC',now(),now());
                    insert into tasks(user_id,id,title,status,completed_at,created_at,updated_at,revision) values
                    ('%1$s','%2$s','Proven','done','2026-11-16T01:00Z',now(),now(),2),
                    ('%1$s','%3$s','Later','done','2026-11-16T01:00Z',now(),now(),4),
                    ('%1$s','%4$s','Unknown','done','2026-11-16T01:00Z',now(),now(),6);
                    insert into xp_events(user_id,id,source_type,source_id,amount,day_key,module,budget_cost,active,revision,anchor_at) values
                    ('%1$s','%5$s','task_completion','%2$s',5,'2026-11-15','tasks',5,true,2,'2026-11-16T01:00Z'),
                    ('%1$s','%6$s','task_completion','%3$s',5,'2026-11-15','tasks',5,true,4,'2026-11-16T01:00Z');
                    insert into xp_transitions(user_id,operation_id,xp_event_id,kind,accepted_at,revision) values
                    ('%1$s','%5$s','%5$s','grant',now(),2),('%1$s','%6$s','%6$s','grant',now(),3);
                    """.formatted(user,proven,later,unknown,grant,otherGrant));
                config.target("12").load().migrate();
                try(var rows=statement.executeQuery("select completion_day_key from tasks where user_id='"+user+"' order by revision")) {
                    assertThat(rows.next()).isTrue();assertThat(rows.getString(1)).isEqualTo("2026-11-15");
                    assertThat(rows.next()).isTrue();assertThat(rows.getString(1)).isNull();
                    assertThat(rows.next()).isTrue();assertThat(rows.getString(1)).isNull();
                }
            }
        }
    }

    @Test void reactivationInstantKeepsArchivedAndReactivatedHabitsAndTheirTitleRule() throws Exception {
        // REQ-HAB-007 / Q309 / Q317: V23 over habits archived and reactivated under V22.
        try(var db=new PostgreSQLContainer("postgres@sha256:5a5a84b19854a9ffaa54082c166ff4ec27473a361e496e5ea167f298f2da9722")) {
            db.start();
            try(var connection=DriverManager.getConnection(db.getJdbcUrl(),db.getUsername(),db.getPassword());var statement=connection.createStatement()) {
                statement.execute("create role ritmo_domain; create role ritmo_identity;");
                var config=org.flywaydb.core.Flyway.configure().dataSource(db.getJdbcUrl(),db.getUsername(),db.getPassword());
                config.target("22").load().migrate();
                String user=Json.id(),insert="""
                    insert into habits(user_id,id,title,title_key,type,schedule_kind,start_day_key,creation_time_context,sort_order,created_at,updated_at,revision,archived_at,series_start_day_key)
                    values('%s','%s','Habito','%s','binary','daily','2026-12-01','{"timezone":"UTC","dayStartHour":0}',0,now(),now(),1,%s,%s)
                    """;
                statement.execute("""
                    insert into users(id,email,email_key,password_hash,display_name,timezone,created_at,updated_at)
                    values('%s','fixture@example.test','fixture@example.test','synthetic','Pessoa','UTC',now(),now())
                    """.formatted(user));
                statement.execute(insert.formatted(user,Json.id(),"arquivado","'2026-12-05T15:00Z'","null"));
                statement.execute(insert.formatted(user,Json.id(),"reativado","null","'2026-12-06'"));
                config.target("23").load().migrate();
                try(var rows=statement.executeQuery("select title_key,archived_at='2026-12-05T15:00Z',series_start_day_key::text,reactivated_at from habits order by title_key")) {
                    assertThat(rows.next()).isTrue();assertThat(rows.getBoolean(2)).isTrue();assertThat(rows.getObject(4)).isNull();
                    assertThat(rows.next()).isTrue();assertThat(rows.getString(3)).isEqualTo("2026-12-06");assertThat(rows.getObject(4)).isNull();
                }
                statement.execute(insert.formatted(user,Json.id(),"arquivado","null","null"));
                assertThatThrownBy(()->statement.execute(insert.formatted(user,Json.id(),"reativado","null","null"))).hasMessageContaining("habits_active_title");
                // The archived habit cannot become active again while the other one holds its title.
                assertThatThrownBy(()->statement.execute("update habits set reactivated_at='2026-12-07T15:00Z' where archived_at is not null")).hasMessageContaining("habits_active_title");
            }
        }
    }

    @Test void theTypeCorrectionKeepsTheExistingHabitsAndRecordsAndNeedsItsThreeFieldsTogether() throws Exception {
        // REQ-HAB-007 / Q323 / Q325: V25 over a habit and a record stored under V24.
        try(var db=new PostgreSQLContainer("postgres@sha256:5a5a84b19854a9ffaa54082c166ff4ec27473a361e496e5ea167f298f2da9722")) {
            db.start();
            try(var connection=DriverManager.getConnection(db.getJdbcUrl(),db.getUsername(),db.getPassword());var statement=connection.createStatement()) {
                statement.execute("create role ritmo_domain; create role ritmo_identity;");
                var config=org.flywaydb.core.Flyway.configure().dataSource(db.getJdbcUrl(),db.getUsername(),db.getPassword());
                config.target("24").load().migrate();
                String user=Json.id(),habit=Json.id();
                statement.execute("""
                    insert into users(id,email,email_key,password_hash,display_name,timezone,created_at,updated_at)
                    values('%s','fixture@example.test','fixture@example.test','synthetic','Pessoa','UTC',now(),now())
                    """.formatted(user));
                statement.execute("""
                    insert into habits(user_id,id,title,title_key,type,schedule_kind,start_day_key,creation_time_context,sort_order,created_at,updated_at,revision)
                    values('%s','%s','Fumar','fumar','negative','daily','2026-12-01','{"timezone":"UTC","dayStartHour":0}',0,now(),now(),1)
                    """.formatted(user,habit));
                statement.execute("insert into habit_streaks(user_id,habit_id,longest_streak,revision) values('%s','%s',9,1)".formatted(user,habit));
                config.target("25").load().migrate();
                try(var rows=statement.executeQuery("select h.type,h.type_corrected_at,h.type_revision,h.type_start_day_key,s.longest_streak,s.kept_days from habits h join habit_streaks s on s.habit_id=h.id")) {
                    assertThat(rows.next()).isTrue();assertThat(rows.getString(1)).isEqualTo("negative");
                    for(int column=2;column<=4;column++) assertThat(rows.getObject(column)).isNull();
                    assertThat(rows.getInt(5)).isEqualTo(9);assertThat(rows.getInt(6)).isZero();
                }
                assertThatThrownBy(()->statement.execute("update habits set type_revision=2")).hasMessageContaining("habits_type_correction_check");
                statement.execute("update habits set type='binary',type_revision=2,type_corrected_at=now(),type_start_day_key='2026-12-10'");
            }
        }
    }

    @Test void negativeHabitsKeepTheExistingHabitsDaysAndFactsAndAcceptOnlyExclusiveDailyRecords() throws Exception {
        // REQ-HAB-012 / Q133 / Q310: V24 over binary and quantitative habits recorded under V23.
        try(var db=new PostgreSQLContainer("postgres@sha256:5a5a84b19854a9ffaa54082c166ff4ec27473a361e496e5ea167f298f2da9722")) {
            db.start();
            try(var connection=DriverManager.getConnection(db.getJdbcUrl(),db.getUsername(),db.getPassword());var statement=connection.createStatement()) {
                statement.execute("create role ritmo_domain; create role ritmo_identity;");
                var config=org.flywaydb.core.Flyway.configure().dataSource(db.getJdbcUrl(),db.getUsername(),db.getPassword());
                config.target("23").load().migrate();
                String user=Json.id(),binary=Json.id(),quantitative=Json.id(),negative=Json.id(),day=Json.id(),operation=Json.id();
                String habit="""
                    insert into habits(user_id,id,title,title_key,type,unit,schedule_kind,start_day_key,creation_time_context,sort_order,created_at,updated_at,revision)
                    values('%s','%s','%s','%s','%s',%s,'%s','2026-12-01','{"timezone":"UTC","dayStartHour":0}',0,now(),now(),1)
                    """;
                statement.execute("""
                    insert into users(id,email,email_key,password_hash,display_name,timezone,created_at,updated_at)
                    values('%s','fixture@example.test','fixture@example.test','synthetic','Pessoa','UTC',now(),now())
                    """.formatted(user));
                statement.execute(habit.formatted(user,binary,"Caminhar","caminhar","binary","null","daily"));
                statement.execute(habit.formatted(user,quantitative,"Agua","agua","quantitative","'L'","daily"));
                statement.execute("insert into habit_day_states(user_id,id,habit_id,day_key,done,revision) values('%s','%s','%s','2026-12-02',true,1)".formatted(user,day,binary));
                String fact="insert into habit_binary_facts(user_id,operation_id,habit_day_id,kind,occurred_at,time_context,accepted_revision,source) values('%s','%s','%s','%s',now(),'{\"timezone\":\"UTC\",\"dayStartHour\":0}',1,'manual')";
                statement.execute(fact.formatted(user,operation,day,"mark"));
                assertThatThrownBy(()->statement.execute(habit.formatted(user,negative,"Fumar","fumar","negative","null","daily"))).hasMessageContaining("habits_type_check");
                config.target("24").load().migrate();
                try(var rows=statement.executeQuery("select count(*) from habits where type in ('binary','quantitative') and revision=1")) {rows.next();assertThat(rows.getInt(1)).isEqualTo(2);}
                try(var rows=statement.executeQuery("select d.done,d.status,f.kind from habit_day_states d join habit_binary_facts f on f.habit_day_id=d.id")) {
                    assertThat(rows.next()).isTrue();assertThat(rows.getBoolean(1)).isTrue();assertThat(rows.getString(2)).isNull();assertThat(rows.getString(3)).isEqualTo("mark");
                }
                statement.execute(habit.formatted(user,negative,"Fumar","fumar","negative","null","daily"));
                assertThatThrownBy(()->statement.execute(habit.formatted(user,Json.id(),"Outro","outro","negative","null","weekdays"))).hasMessageContaining("habits_negative_daily_check");
                assertThatThrownBy(()->statement.execute(habit.formatted(user,Json.id(),"Outro","outro","negative","'L'","daily"))).hasMessageContaining("habits_unit_check");
                assertThatThrownBy(()->statement.execute(habit.formatted(user,Json.id(),"Outro","outro","quantitative","null","daily"))).hasMessageContaining("habits_unit_check");
                String record="insert into habit_day_states(user_id,id,habit_id,day_key,done,status,revision) values('%s','%s','%s','%s',%s,'%s',1)",recorded=Json.id();
                statement.execute(record.formatted(user,recorded,negative,"2026-12-02","true","resisted"));
                statement.execute(record.formatted(user,Json.id(),negative,"2026-12-03","false","relapse"));
                assertThatThrownBy(()->statement.execute(record.formatted(user,Json.id(),negative,"2026-12-04","true","relapse"))).hasMessageContaining("habit_day_states_status_check");
                statement.execute(fact.formatted(user,Json.id(),recorded,"resisted"));
                statement.execute(fact.formatted(user,Json.id(),recorded,"relapse"));
                assertThatThrownBy(()->statement.execute(fact.formatted(user,Json.id(),recorded,"other"))).hasMessageContaining("habit_binary_facts_kind_check");
                // V38 (spec/00 §13.2): the origins of the assistant enter the CHECK and the existing marks stay as they were.
                String origin=fact.replace("'manual'","'%s'");
                assertThatThrownBy(()->statement.execute(origin.formatted(user,Json.id(),day,"mark","assistant_voice"))).hasMessageContaining("habit_binary_facts_source_check");
                config.target("38").load().migrate();
                try(var rows=statement.executeQuery("select source from habit_binary_facts where operation_id='"+operation+"'")) {rows.next();assertThat(rows.getString(1)).isEqualTo("manual");}
                for(String source:java.util.List.of("notification","assistant_text","assistant_voice")) statement.execute(origin.formatted(user,Json.id(),day,"mark",source));
                assertThatThrownBy(()->statement.execute(origin.formatted(user,Json.id(),day,"mark","assistant"))).hasMessageContaining("habit_binary_facts_source_check");
            }
        }
    }
}
