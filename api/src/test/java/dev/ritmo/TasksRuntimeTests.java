package dev.ritmo;

import dev.ritmo.shared.Json;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.stream.StreamSupport;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.testcontainers.postgresql.PostgreSQLContainer;
import tools.jackson.databind.JsonNode;
import static org.assertj.core.api.Assertions.assertThat;

/** Issue 03 of slice 6: create, complete and uncomplete a task end to end through HTTP with XP of module tasks. */
@SpringBootTest(webEnvironment=SpringBootTest.WebEnvironment.RANDOM_PORT)
class TasksRuntimeTests {
    static final PostgreSQLContainer POSTGRES=new PostgreSQLContainer("postgres@sha256:5a5a84b19854a9ffaa54082c166ff4ec27473a361e496e5ea167f298f2da9722");
    static final Instant T0=Instant.parse("2026-11-16T15:00:00Z");
    static final String CONTEXT="{\"timezone\":\"America/Sao_Paulo\",\"dayStartHour\":4}";
    static {
        POSTGRES.start();
        try(var connection=DriverManager.getConnection(POSTGRES.getJdbcUrl(),POSTGRES.getUsername(),POSTGRES.getPassword());var statement=connection.createStatement()) {
            statement.execute("CREATE ROLE ritmo_domain LOGIN PASSWORD 'test-domain'; CREATE ROLE ritmo_identity LOGIN PASSWORD 'test-identity';");
        } catch(SQLException e) {throw new ExceptionInInitializerError(e);}
    }
    @DynamicPropertySource static void database(DynamicPropertyRegistry properties) {
        properties.add("server.address",()->"127.0.0.1");
        properties.add("ritmo.sync-retention.enabled",()->false);
        for(String scope:List.of("api-ip","account","login","register","reset-request","reset-confirm","refresh","revoke"))
            properties.add("ritmo.rate-limits."+scope+".capacity",()->1000000);
        properties.add("spring.datasource.url",POSTGRES::getJdbcUrl);
        properties.add("spring.datasource.username",()->"ritmo_domain");
        properties.add("spring.datasource.password",()->"test-domain");
        properties.add("spring.flyway.url",POSTGRES::getJdbcUrl);
        properties.add("spring.flyway.user",POSTGRES::getUsername);
        properties.add("spring.flyway.password",POSTGRES::getPassword);
        properties.add("ritmo.identity.url",POSTGRES::getJdbcUrl);
        properties.add("ritmo.identity.username",()->"ritmo_identity");
        properties.add("ritmo.identity.password",()->"test-identity");
        properties.add("ritmo.signing-key",()->java.util.Base64.getEncoder().encodeToString(new byte[32]));
        properties.add("ritmo.recovery.origin",()->"https://api.example.test");
        properties.add("ritmo.recovery.from",()->"no-reply@example.test");
    }
    static final MutableClock CLOCK=new MutableClock();
    static class MutableClock extends java.time.Clock {
        private volatile Instant now=T0;
        @Override public Instant instant() {return now;}
        @Override public java.time.ZoneId getZone() {return java.time.ZoneOffset.UTC;}
        @Override public java.time.Clock withZone(java.time.ZoneId zone) {return java.time.Clock.fixed(now,zone);}
    }
    @TestConfiguration(proxyBeanMethods=false)
    static class TestTime {@Bean @Primary java.time.Clock taskClock() {return CLOCK;}}
    @BeforeEach void resetTime() {CLOCK.now=T0;}
    @LocalServerPort int port;
    @org.springframework.beans.factory.annotation.Autowired dev.ritmo.shared.Contract contract;

    private HttpResponse<String> send(String method,String path,String token,String key,String body) throws Exception {
        return send(method,path,token,key,body,false);
    }
    private HttpResponse<String> send(String method,String path,String token,String key,String body,boolean protections) throws Exception {
        return send(method,path,token,key,body,protections,false);
    }
    private HttpResponse<String> send(String method,String path,String token,String key,String body,boolean protections,boolean rewards) throws Exception {
        var request=HttpRequest.newBuilder(URI.create("http://127.0.0.1:"+port+"/api/v1/"+path))
            .header("Content-Type","application/json").header("X-Ritmo-Protocol","m1.1").header("X-App-Version","0.1.0");
        if(protections) request.header("X-Ritmo-Streak-Protections","1");
        if(rewards) request.header("X-Ritmo-Achievement-Rewards","1");
        if(key!=null) request.header("Idempotency-Key",key);
        if(token!=null) request.header("Authorization","Bearer "+token);
        request.method(method,body==null?HttpRequest.BodyPublishers.noBody():HttpRequest.BodyPublishers.ofString(body));
        return HttpClient.newHttpClient().send(request.build(),HttpResponse.BodyHandlers.ofString());
    }
    private JsonNode call(String method,String path,String token,String key,String body,int expected) throws Exception {
        var response=send(method,path,token,key,body);
        assertThat(response.statusCode()).as(response.body()).isEqualTo(expected);
        return Json.read(response.body());
    }
    record Client(String user,String token,String device,int[] sequence) {
        String op(String operationId,Instant occurredAt,String command) {
            return "{\"operationId\":\""+operationId+"\",\"deviceId\":\""+device+"\",\"clientSequence\":"+(++sequence[0])
                +",\"occurredAt\":\""+occurredAt+"\",\"dependsOn\":[],\"command\":"+command+"}";
        }
    }
    private Client account(String prefix) throws Exception {
        String device=Json.id();
        var session=call("POST","auth/register",null,Json.id(),"{\"email\":\""+prefix+Json.id()+"@example.test\",\"password\":\"fixture-password\",\"displayName\":\"Pessoa\",\"deviceId\":\""+device+"\"}",201);
        return new Client(session.path("accountId").asString(),session.path("accessToken").asString(),device,new int[]{0});
    }
    private Client device(Client account) {return new Client(account.user(),account.token(),Json.id(),new int[]{0});}
    private JsonNode pushKeyed(Client client,String key,String... operations) throws Exception {
        return call("POST","sync/push",client.token(),key,"{\"operations\":["+String.join(",",operations)+"]}",200);
    }
    private JsonNode push(Client client,String... operations) throws Exception {return pushKeyed(client,Json.id(),operations);}
    static String create(String task,String priority,Instant createdAt) {
        return "{\"type\":\"task.create\",\"taskId\":\""+task+"\",\"title\":\"  Pagar conta  \",\"notes\":null,\"priority\":\""+priority
            +"\",\"dueDate\":null,\"dueAt\":null,\"parentId\":null,\"tagIds\":[],\"reminderEnabled\":true,\"sortOrder\":0,\"createdAt\":\""+createdAt+"\"}";
    }
    static String complete(String task,Instant completedAt,String day) {
        return "{\"type\":\"task.complete\",\"taskId\":\""+task+"\",\"completedAt\":\""+completedAt+"\",\"dayKey\":\""+day+"\",\"timeContext\":"+CONTEXT+"}";
    }
    static String uncomplete(String task) {return "{\"type\":\"task.uncomplete\",\"taskId\":\""+task+"\"}";}
    static List<JsonNode> kind(JsonNode result,String kind) {
        return StreamSupport.stream(result.at("/results/0/projections").spliterator(),false).filter(e->e.path("kind").asString().equals(kind)).map(e->e.path("value")).toList();
    }
    static String status(JsonNode result) {return result.at("/results/0/receipt/status").asString();}
    static String error(JsonNode result) {return result.at("/results/0/receipt/error/code").asString();}
    private Connection owner() throws SQLException {return DriverManager.getConnection(POSTGRES.getJdbcUrl(),POSTGRES.getUsername(),POSTGRES.getPassword());}
    private int count(String query) throws SQLException {
        try(var connection=owner();var statement=connection.createStatement();var rows=statement.executeQuery(query)) {rows.next();return rows.getInt(1);}
    }

    @Test void aTaskIsCreatedWithoutDeadlineCompletedAndUncompletedWithXpOfModuleTasks() throws Exception {
        var client=account("tasks-flow");String task=Json.id();
        var created=push(client,client.op(Json.id(),T0.minusSeconds(120),create(task,"high",T0.minusSeconds(120))));
        assertThat(status(created)).isEqualTo("accepted");
        var projected=kind(created,"task").getFirst();
        assertThat(projected.path("title").asString()).isEqualTo("Pagar conta");
        assertThat(projected.path("dueDate").isNull()&&projected.path("dueAt").isNull()).isTrue();
        assertThat(projected.path("status").asString()).isEqualTo("todo");

        var done=push(client,client.op(Json.id(),T0.minusSeconds(60),complete(task,T0.minusSeconds(60),"2026-11-16")));
        assertThat(kind(done,"task").getFirst().path("status").asString()).isEqualTo("done");
        assertThat(kind(done,"task").getFirst().path("completionDayKey").asString()).isEqualTo("2026-11-16");
        var grant=kind(done,"xpGrant").getFirst();
        assertThat(grant.path("sourceType").asString()).isEqualTo("task_completion");
        assertThat(grant.path("sourceId").asString()).isEqualTo(task);
        assertThat(grant.path("module").asString()).isEqualTo("tasks");
        assertThat(grant.path("amount").asInt()).isEqualTo(12);
        // Q196 (issue 11 criterion 3): the pull carries the anchor so the projection reverts exactly like the server.
        assertThat(Instant.parse(grant.path("anchorAt").asString())).isEqualTo(T0.minusSeconds(60));
        assertThat(grant.path("budgetCost").asInt()).isEqualTo(12);
        assertThat(kind(done,"xpBudget").getFirst().path("consumed").asInt()).isEqualTo(12);
        assertThat(kind(done,"xpDecision").getFirst().path("outcome").asString()).isEqualTo("granted");

        // Edge case 5: undo inside 24 h reverts, redo restores the same grant without a second consumption.
        var undone=push(client,client.op(Json.id(),T0,uncomplete(task)));
        assertThat(kind(undone,"task").getFirst().path("status").asString()).isEqualTo("todo");
        assertThat(kind(undone,"task").getFirst().path("completedAt").isNull()).isTrue();
        assertThat(kind(undone,"task").getFirst().path("completionDayKey").isNull()).isTrue();
        assertThat(kind(undone,"xpGrant").getFirst().path("active").asBoolean()).isFalse();
        CLOCK.now=T0.plusSeconds(120);
        var redone=push(client,client.op(Json.id(),T0.plusSeconds(60),complete(task,T0.plusSeconds(60),"2026-11-16")));
        var restored=kind(redone,"xpGrant").getFirst();
        assertThat(restored.path("grantId").asString()).isEqualTo(grant.path("grantId").asString());
        assertThat(restored.path("active").asBoolean()).isTrue();
        assertThat(Instant.parse(restored.path("anchorAt").asString())).isEqualTo(T0.minusSeconds(60));
        assertThat(kind(redone,"xpBudget")).isEmpty();
        var again=push(client,client.op(Json.id(),T0.plusSeconds(90),complete(task,T0.plusSeconds(90),"2026-11-16")));
        assertThat(kind(again,"xpGrant")).isEmpty();
        assertThat(count("select count(*) from xp_events where user_id='"+client.user()+"'")).isEqualTo(1);
        assertThat(count("select consumed from xp_daily_budgets where user_id='"+client.user()+"' and module='tasks'")).isEqualTo(12);
        assertThat(count("select count(*) from xp_transitions where user_id='"+client.user()+"'")).isEqualTo(3);

        // Q196: the window stays anchored on the granting completion (T0-60 s); the redo at T0+60 s does not move it.
        CLOCK.now=T0.plusSeconds(26*3600);
        var late=push(client,client.op(Json.id(),T0.plusSeconds(24*3600),uncomplete(task)));
        assertThat(status(late)).isEqualTo("accepted");
        assertThat(kind(late,"task").getFirst().path("status").asString()).isEqualTo("todo");
        assertThat(kind(late,"xpGrant")).isEmpty();
        assertThat(count("select count(*) from xp_events where user_id='"+client.user()+"' and active")).isEqualTo(1);
        // Preserved XP is definitive: completing and reopening again within 24 h of the new completion keeps it.
        var nextDay=push(client,client.op(Json.id(),CLOCK.now,complete(task,CLOCK.now,"2026-11-17")));
        assertThat(kind(nextDay,"task").getFirst().path("completionDayKey").asString()).isEqualTo("2026-11-17");
        push(client,client.op(Json.id(),CLOCK.now,uncomplete(task)));
        assertThat(count("select count(*) from xp_events where user_id='"+client.user()+"' and active")).isEqualTo(1);
        assertThat(count("select count(*) from xp_events where user_id='"+client.user()+"'")).isEqualTo(1);
    }

    @Test void futureInstantsAndForeignLogicalDaysAreRefused() throws Exception {
        var client=account("tasks-future");String task=Json.id();
        // Q263 (21/11/2026): up to 5 min ahead of the acceptance is a device clock slightly fast, stored as the acceptance.
        assertThat(error(push(client,client.op(Json.id(),T0,create(task,"none",T0.plusSeconds(301)))))).isEqualTo("day_invalid");
        var created=push(client,client.op(Json.id(),T0,create(task,"none",T0.plusSeconds(1))));
        assertThat(status(created)).isEqualTo("accepted");
        assertThat(Instant.parse(kind(created,"task").getFirst().path("createdAt").asString())).isEqualTo(T0);
        assertThat(error(push(client,client.op(Json.id(),T0,complete(task,T0.plusSeconds(301),"2026-11-16"))))).isEqualTo("day_invalid");
        String ahead=Json.id();
        push(client,client.op(Json.id(),T0,create(ahead,"none",T0.minusSeconds(60))));
        var done=push(client,client.op(Json.id(),T0,complete(ahead,T0.plusSeconds(299),"2026-11-16")));
        assertThat(status(done)).isEqualTo("accepted");
        var projected=kind(done,"task").getFirst();
        assertThat(Instant.parse(projected.path("completedAt").asString())).isEqualTo(T0);
        // A past instant is stored as the client sent it.
        assertThat(Instant.parse(projected.path("createdAt").asString())).isEqualTo(T0.minusSeconds(60));
        // The XP day is the logical day of completedAt in the command context: 02:00 local still belongs to the 15th.
        Instant early=Instant.parse("2026-11-16T05:00:00Z");
        assertThat(error(push(client,client.op(Json.id(),T0,complete(task,early,"2026-11-16"))))).isEqualTo("day_invalid");
        assertThat(status(push(client,client.op(Json.id(),T0,complete(task,early,"2026-11-15"))))).isEqualTo("accepted");
        // Subtask rules are covered by TasksEditingTests (issue 04); an unknown tag is inaccessible.
        String tagged=create(Json.id(),"none",T0).replace("\"tagIds\":[]","\"tagIds\":[\""+Json.id()+"\"]");
        assertThat(error(push(client,client.op(Json.id(),T0,tagged)))).isEqualTo("resource_inaccessible");
        // A reused id is a definitive conflict, never an overwrite.
        assertThat(error(push(client,client.op(Json.id(),T0,create(task,"high",T0))))).isEqualTo("id_content_conflict");
    }

    @Test void theDoubleCostAndTheCapOf150ReachLimitWithoutExceedingIt() throws Exception {
        var client=account("tasks-cap");
        var ops=new ArrayList<String>();
        // REQ-GAM-006: completed within 10 s of creation, a high task costs 24 of the cap (Q197).
        for(int index=0;index<6;index++) {
            String task=Json.id();
            ops.add(client.op(Json.id(),T0.minusSeconds(30),create(task,"high",T0.minusSeconds(30))));
            ops.add(client.op(Json.id(),T0.minusSeconds(25),complete(task,T0.minusSeconds(25),"2026-11-16")));
        }
        push(client,ops.toArray(String[]::new));
        assertThat(count("select consumed from xp_daily_budgets where user_id='"+client.user()+"' and module='tasks'")).isEqualTo(144);
        String fits=Json.id(),denied=Json.id();
        push(client,client.op(Json.id(),T0.minusSeconds(60),create(fits,"low",T0.minusSeconds(60))),client.op(Json.id(),T0.minusSeconds(60),create(denied,"none",T0.minusSeconds(60))));
        var fit=push(client,client.op(Json.id(),T0,complete(fits,T0,"2026-11-16")));
        assertThat(kind(fit,"xpGrant").getFirst().path("budgetCost").asInt()).isEqualTo(5);
        var limit=push(client,client.op(Json.id(),T0,complete(denied,T0,"2026-11-16")));
        assertThat(status(limit)).isEqualTo("accepted");
        assertThat(kind(limit,"task").getFirst().path("status").asString()).isEqualTo("done");
        assertThat(kind(limit,"task").getFirst().path("completionDayKey").asString()).isEqualTo("2026-11-16");
        assertThat(kind(limit,"xpDecision").getFirst().path("outcome").asString()).isEqualTo("limit_reached");
        assertThat(kind(limit,"xpGrant")).isEmpty();
        assertThat(count("select consumed from xp_daily_budgets where user_id='"+client.user()+"' and module='tasks'")).isEqualTo(149);
        // limit_reached is preserved: undo and redo never turn it into a grant.
        push(client,client.op(Json.id(),T0,uncomplete(denied)),client.op(Json.id(),T0,complete(denied,T0,"2026-11-16")));
        assertThat(count("select count(*) from xp_award_decisions where user_id='"+client.user()+"' and outcome='limit_reached'")).isEqualTo(1);
        assertThat(count("select count(*) from xp_events where user_id='"+client.user()+"'")).isEqualTo(7);
        // Habits keep their own cap (REQ-GAM-002a): the task budget never touches the habits row.
        assertThat(count("select count(*) from xp_daily_budgets where user_id='"+client.user()+"' and module='habits'")).isZero();
    }

    @Test void streakPreferenceConvergesThroughSyncAndNeverCrossesAccounts() throws Exception {
        var a=account("streak-a");var b=account("streak-b");
        String cursorA=firstPullCursor(a),cursorB=firstPullCursor(b);
        String disable="{\"type\":\"profile.patch\",\"patch\":{\"streaksEnabled\":false}}";
        String enable="{\"type\":\"profile.patch\",\"patch\":{\"streaksEnabled\":true}}";
        var updated=push(a,a.op(Json.id(),T0,disable));
        assertThat(kind(updated,"profile").getFirst().path("streaksEnabled").asBoolean()).isFalse();
        var otherDevice=device(a);
        var pulled=call("GET","sync/pull?cursor="+cursorA,otherDevice.token(),null,null,200);
        assertThat(pulled.at("/changes/0/entities/0/value/streaksEnabled").asBoolean(true)).isFalse();
        assertThat(call("GET","sync/pull?cursor="+cursorB,b.token(),null,null,200).path("changes")).isEmpty();
        try(var connection=DriverManager.getConnection(POSTGRES.getJdbcUrl(),"ritmo_domain","test-domain");var statement=connection.createStatement()) {
            connection.setAutoCommit(false);
            statement.execute("set local app.user_id='"+b.user()+"'");
            try(var rows=statement.executeQuery("select streaks_enabled from users where id='"+a.user()+"'")) {assertThat(rows.next()).isFalse();}
            try(var rows=statement.executeQuery("select streaks_enabled from users where id='"+b.user()+"'")) {assertThat(rows.next()).isTrue();assertThat(rows.getBoolean(1)).isTrue();}
        }
        assertThat(kind(push(otherDevice,otherDevice.op(Json.id(),T0,enable)),"profile").getFirst().path("streaksEnabled").asBoolean()).isTrue();
    }

    @Test void streakReminderTimeSyncsPerFieldAndIsolatedAcrossAccounts() throws Exception {
        var a=account("reminder-time");var peer=device(a);var b=account("reminder-time-other");
        assertThat(protectionSnapshot(a).path("entities").get(0).at("/value/streakReminderTime").isNull()).isTrue();
        var timePatch=push(a,a.op(Json.id(),T0,
            """
            {"type":"profile.patch","patch":{"streakReminderTime":"23:00"}}
            """));
        assertThat(kind(timePatch,"profile").getFirst().path("streakReminderTime").asString()).isEqualTo("23:00");
        var toggle=push(peer,peer.op(Json.id(),T0,
            """
            {"type":"profile.patch","patch":{"streaksEnabled":false}}
            """));
        assertThat(kind(toggle,"profile").getFirst().path("streakReminderTime").asString()).isEqualTo("23:00");
        assertThat(protectionSnapshot(b).path("entities").get(0).at("/value/streakReminderTime").isNull()).isTrue();
        var clear=push(peer,peer.op(Json.id(),T0,
            """
            {"type":"profile.patch","patch":{"streakReminderTime":null}}
            """));
        assertThat(kind(clear,"profile").getFirst().path("streakReminderTime").isNull()).isTrue();
        assertThat(kind(clear,"profile").getFirst().path("streaksEnabled").asBoolean()).isFalse();
        var invalid=Json.object();
        invalid.set("operations",Json.array().add(Json.read(a.op(Json.id(),T0,
            """
            {"type":"profile.patch","patch":{"streakReminderTime":"24:00"}}
            """))));
        call("POST","sync/push",a.token(),Json.id(),invalid.toString(),400);
        try(var connection=DriverManager.getConnection(POSTGRES.getJdbcUrl(),"ritmo_domain","test-domain");var statement=connection.createStatement()) {
            connection.setAutoCommit(false);statement.execute("set local app.user_id='"+b.user()+"'");
            try(var rows=statement.executeQuery("select streak_reminder_time from users where id='"+a.user()+"'")) {assertThat(rows.next()).isFalse();}
        }
    }

    /** REQ-BRF-004 / REQ-BRF-006 (Q146, Q148, Q361): layout and morning time are per account, LWW per field. */
    @Test void briefingPreferencesSyncPerFieldAndIsolatedAcrossAccounts() throws Exception {
        var a=account("briefing-prefs");var peer=device(a);var b=account("briefing-prefs-other");
        var initial=protectionSnapshot(a).path("entities").get(0).path("value");
        assertThat(initial.path("briefingLayout").isNull()).isTrue();
        assertThat(initial.path("briefingTime").asString()).isEqualTo("07:00");
        var layout=push(a,a.op(Json.id(),T0,
            """
            {"type":"profile.patch","patch":{"briefingLayout":[{"card":"tasks.today","hidden":false},{"card":"agenda.today","hidden":true}]}}
            """));
        var saved=kind(layout,"profile").getFirst().path("briefingLayout");
        assertThat(saved.size()).isEqualTo(2);
        assertThat(saved.get(0).path("card").asString()).isEqualTo("tasks.today");
        assertThat(saved.get(1).path("hidden").asBoolean()).isTrue();
        var time=push(peer,peer.op(Json.id(),T0,
            """
            {"type":"profile.patch","patch":{"briefingTime":"06:30"}}
            """));
        assertThat(kind(time,"profile").getFirst().path("briefingTime").asString()).isEqualTo("06:30");
        assertThat(kind(time,"profile").getFirst().path("briefingLayout").size()).isEqualTo(2);
        var off=push(peer,peer.op(Json.id(),T0,
            """
            {"type":"profile.patch","patch":{"briefingLayout":null,"briefingTime":null}}
            """));
        assertThat(kind(off,"profile").getFirst().path("briefingLayout").isNull()).isTrue();
        assertThat(kind(off,"profile").getFirst().path("briefingTime").isNull()).isTrue();
        var other=protectionSnapshot(b).path("entities").get(0).path("value");
        assertThat(other.path("briefingLayout").isNull()).isTrue();
        assertThat(other.path("briefingTime").asString()).isEqualTo("07:00");
        for(var patch:new String[]{"{\"briefingLayout\":[]}","{\"briefingLayout\":[{\"card\":\"today\",\"hidden\":false}]}","{\"briefingTime\":\"07:00:00\"}"}) {
            var invalid=Json.object();
            invalid.set("operations",Json.array().add(Json.read(a.op(Json.id(),T0,"{\"type\":\"profile.patch\",\"patch\":"+patch+"}"))));
            call("POST","sync/push",a.token(),Json.id(),invalid.toString(),400);
        }
        try(var connection=DriverManager.getConnection(POSTGRES.getJdbcUrl(),"ritmo_domain","test-domain");var statement=connection.createStatement()) {
            connection.setAutoCommit(false);statement.execute("set local app.user_id='"+b.user()+"'");
            try(var rows=statement.executeQuery("select briefing_layout from users where id='"+a.user()+"'")) {assertThat(rows.next()).isFalse();}
        }
    }

    private String firstPullCursor(Client client) throws Exception {
        var manifest=call("POST","sync/snapshots",client.token(),null,"{}",201);
        var page=call("GET","sync/snapshots/"+manifest.path("snapshotId").asString()+"?cursor="+manifest.path("firstPageCursor").asString(),client.token(),null,null,200);
        return page.path("pullCursor").asString();
    }

    private JsonNode protectionCall(Client client,String method,String path,String body,int status) throws Exception {
        var response=send(method,path,client.token(),null,body,true);
        assertThat(response.statusCode()).as(response.body()).isEqualTo(status);
        return Json.read(response.body());
    }

    private JsonNode protectionSnapshot(Client client) throws Exception {
        var manifest=protectionCall(client,"POST","sync/snapshots","{}",201);
        return protectionCall(client,"GET","sync/snapshots/"+manifest.path("snapshotId").asString()+"?cursor="+manifest.path("firstPageCursor").asString(),null,200);
    }

    private static List<JsonNode> protectionChanges(JsonNode pull) {
        var result=new ArrayList<JsonNode>();
        for(var change:pull.path("changes")) for(var entity:change.path("entities")) if(entity.path("kind").asString().equals("streakProtection")) {
            assertThat(change.path("operationResults")).isEmpty();
            result.add(entity.path("value"));
        }
        return result;
    }

    private String habitCommand(String type,String habit,String day,String title) {
        if(type.equals("habit.mark")) return """
            {"type":"habit.mark","habitId":"%s","dayKey":"%s","timeContext":%s,"observedUndoIds":[]}
            """.formatted(habit,day,CONTEXT);
        return """
            {"type":"habit.create","habitId":"%s","title":"%s","habitType":"binary","scheduleKind":"daily",
            "startDayKey":"%s","timeContext":%s,"iconKey":null,"colorToken":null,"sortOrder":0}
            """.formatted(habit,title,day,CONTEXT);
    }

    @Test void protectionsSynchronizeOnceAndOnlyACompleteCorrectionReleasesTheSharedDay() throws Exception {
        var a=account("protection-a");var nextDevice=device(a);var b=account("protection-b");
        String h1=Json.id(),h2=Json.id(),day="2026-11-16";
        for(var habit:List.of(h1,h2)) {
            assertThat(status(push(a,a.op(Json.id(),T0,habitCommand("habit.create",habit,day,habit))))).isEqualTo("accepted");
            assertThat(status(push(a,a.op(Json.id(),T0,habitCommand("habit.mark",habit,day,""))))).isEqualTo("accepted");
        }
        String legacy=firstPullCursor(a),first=protectionSnapshot(a).path("pullCursor").asString();
        String second=protectionSnapshot(nextDevice).path("pullCursor").asString();
        protectionCall(a,"GET","sync/pull?cursor="+legacy,null,409);
        CLOCK.now=T0.plusSeconds(4*86400L);

        var initial=protectionCall(a,"GET","sync/pull?cursor="+first,null,200);
        contract.validate("PullResponse",initial);
        var protectedDays=protectionChanges(initial);
        assertThat(initial.path("streakProtectionsThrough").asString()).isEqualTo("2026-11-19");
        assertThat(protectedDays).extracting(value->value.path("dayKey").asString()).containsExactly("2026-11-17","2026-11-18");
        assertThat(protectionChanges(protectionCall(nextDevice,"GET","sync/pull?cursor="+second,null,200))).isEqualTo(protectedDays);
        assertThat(call("GET","sync/pull?cursor="+legacy,a.token(),null,null,200).path("changes")).isEmpty();
        assertThat(count("select count(*) from xp_events where user_id='"+a.user()+"'")).isEqualTo(2);

        String firstAbsence="2026-11-17";
        assertThat(status(push(a,a.op(Json.id(),T0.plusSeconds(86400L),habitCommand("habit.mark",h1,firstAbsence,""))))).isEqualTo("accepted");
        var partial=protectionCall(a,"GET","sync/pull?cursor="+initial.path("nextCursor").asString(),null,200);
        assertThat(protectionChanges(partial)).isEmpty();
        assertThat(status(push(nextDevice,nextDevice.op(Json.id(),T0.plusSeconds(86400L),habitCommand("habit.mark",h2,firstAbsence,""))))).isEqualTo("accepted");
        var corrected=protectionCall(a,"GET","sync/pull?cursor="+partial.path("nextCursor").asString(),null,200);
        contract.validate("PullResponse",corrected);
        var changes=protectionChanges(corrected);
        assertThat(changes).extracting(value->value.path("dayKey").asString()).containsExactly(firstAbsence,"2026-11-19");
        assertThat(changes.getFirst().path("protectionId")).isEqualTo(protectedDays.getFirst().path("protectionId"));
        assertThat(changes.getFirst().path("releasedAt").asString()).endsWith("Z");
        assertThat(changes.getLast().path("releasedAt").isNull()).isTrue();
        assertThat(protectionChanges(protectionCall(a,"GET","sync/pull?cursor="+corrected.path("nextCursor").asString(),null,200))).isEmpty();
        assertThat(count("select count(*) from streak_protections where user_id='"+a.user()+"' and released_at is null")).isEqualTo(2);
        assertThat(count("select count(*) from xp_events where user_id='"+a.user()+"'")).isEqualTo(4);
        assertThat(java.util.stream.StreamSupport.stream(protectionSnapshot(b).path("entities").spliterator(),false)
            .anyMatch(entity->entity.path("kind").asString().equals("streakProtection"))).isFalse();
        try(var connection=DriverManager.getConnection(POSTGRES.getJdbcUrl(),"ritmo_domain","test-domain");var statement=connection.createStatement()) {
            connection.setAutoCommit(false);
            statement.execute("set local app.user_id='"+b.user()+"'");
            try(var rows=statement.executeQuery("select id from streak_protections where user_id='"+a.user()+"'")) {assertThat(rows.next()).isFalse();}
        }
    }

    private JsonNode rewardCall(Client client,String method,String path,String body,int expected) throws Exception {
        var response=send(method,path,client.token(),method.equals("POST")?Json.id():null,body,true,true);
        assertThat(response.statusCode()).as(response.body()).isEqualTo(expected);
        return Json.read(response.body());
    }

    private JsonNode rewardSnapshot(Client client) throws Exception {
        var manifest=rewardCall(client,"POST","sync/snapshots","{}",201);
        var page=rewardCall(client,"GET","sync/snapshots/"+manifest.path("snapshotId").asString()+"?cursor="+
            manifest.path("firstPageCursor").asString(),null,200);
        contract.validate("SnapshotPage",page);
        return page;
    }

    private static List<JsonNode> rewardEntities(JsonNode entities) {
        return StreamSupport.stream(entities.spliterator(),false).filter(entity->
            entity.path("kind").asString().equals("achievement")||entity.at("/value/module").asString().equals("achievements")).toList();
    }

    @Test void rewardsReplayValidHistoryOnceAndRemainAfterTheSourceIsUndone() throws Exception {
        var client=account("rewards-a");var device=device(client);var other=account("rewards-b");
        String habit=Json.id();var start=java.time.LocalDate.parse("2026-11-16");
        push(client,client.op(Json.id(),T0,habitCommand("habit.create",habit,start.toString(),"Caminhar")));
        for(int offset:new int[]{0,1,3,4,5,6,7}) {
            CLOCK.now=T0.plusSeconds(86400L*offset);
            var mark=push(client,client.op(Json.id(),CLOCK.now,habitCommand("habit.mark",habit,start.plusDays(offset).toString(),"")));
            assertThat(status(mark)).isEqualTo("accepted");
        }
        String lastDay=start.plusDays(7).toString();
        String undo="""
            {"type":"habit.unmark","habitId":"%s","dayKey":"%s","timeContext":%s}
            """.formatted(habit,lastDay,CONTEXT);
        String firstUndoId=Json.id();
        push(client,client.op(firstUndoId,CLOCK.now,undo));
        String oldCursor=firstPullCursor(client);
        rewardCall(client,"GET","sync/pull?cursor="+oldCursor,null,409);

        var before=rewardSnapshot(client);
        assertThat(rewardEntities(before.path("entities"))).hasSize(2).anyMatch(e->e.at("/value/code").asString().equals("perfect_day"));
        assertThat(rewardEntities(rewardSnapshot(other).path("entities"))).isEmpty();
        String modern=before.path("pullCursor").asString();
        try(var connection=DriverManager.getConnection(POSTGRES.getJdbcUrl(),"ritmo_domain","test-domain");var statement=connection.createStatement()) {
            connection.setAutoCommit(false);
            statement.execute("set local app.user_id='"+other.user()+"'");
            try(var rows=statement.executeQuery("select id from user_achievements where user_id='"+client.user()+"'")) {assertThat(rows.next()).isFalse();}
        }

        String mark="""
            {"type":"habit.mark","habitId":"%s","dayKey":"%s","timeContext":%s,"observedUndoIds":["%s"]}
            """.formatted(habit,lastDay,CONTEXT,firstUndoId);
        var body=Json.object();body.set("operations",Json.array().add(Json.read(client.op(Json.id(),CLOCK.now,mark)))
            .add(Json.read(client.op(Json.id(),CLOCK.now,undo))));
        var accepted=rewardCall(client,"POST","sync/push",body.toString(),200);
        assertThat(accepted.at("/results/0/receipt/status").asString()).isEqualTo("accepted");
        assertThat(accepted.at("/results/1/receipt/status").asString()).isEqualTo("accepted");

        var pull=rewardCall(device,"GET","sync/pull?cursor="+modern,null,200);
        org.assertj.core.api.Assertions.assertThatCode(()->contract.validate("PullResponse",pull)).as(pull.toString()).doesNotThrowAnyException();
        var awards=new ArrayList<JsonNode>();
        for(var change:pull.path("changes")) awards.addAll(rewardEntities(change.path("entities")));
        assertThat(awards).hasSize(5);
        assertThat(awards.stream().filter(entity->entity.path("kind").asString().equals("achievement"))
            .map(entity->entity.at("/value/code").asString())).containsExactlyInAnyOrder("first_week","streak_7");
        assertThat(awards.stream().filter(entity->entity.path("kind").asString().equals("xpGrant"))
            .map(entity->entity.at("/value/budgetCost").asInt())).containsOnly(0);
        assertThat(rewardEntities(rewardSnapshot(client).path("entities"))).hasSize(7);
        var legacy=call("GET","sync/pull?cursor="+oldCursor,client.token(),null,null,200);
        for(var change:legacy.path("changes")) assertThat(rewardEntities(change.path("entities"))).isEmpty();
        var stable=rewardCall(client,"GET","sync/pull?cursor="+pull.path("nextCursor").asString(),null,200);
        assertThat(stable.path("changes")).isEmpty();
    }

    @Test void replaysAndTwoClientsCompletingTheSameTaskGrantOnce() throws Exception {
        var a=account("tasks-replay");var b=device(a);String task=Json.id(),key=Json.id();
        String createOp=a.op(Json.id(),T0.minusSeconds(60),create(task,"medium",T0.minusSeconds(60)));
        String completeA=a.op(Json.id(),T0,complete(task,T0,"2026-11-16"));
        var first=pushKeyed(a,key,createOp,completeA);
        var replay=pushKeyed(a,key,createOp,completeA);
        assertThat(replay.at("/results/1/replayed").asBoolean()).isTrue();
        assertThat(replay.at("/results/1/receipt/acceptedRevision").asString()).isEqualTo(first.at("/results/1/receipt/acceptedRevision").asString());
        assertThat(push(a,completeA).at("/results/0/replayed").asBoolean()).isTrue();
        // A second device completed offline too: one completion, one decision, one grant (REQ-GAM-001).
        var second=push(b,b.op(Json.id(),T0.minusSeconds(10),complete(task,T0.minusSeconds(10),"2026-11-16")));
        assertThat(status(second)).isEqualTo("accepted");
        assertThat(kind(second,"task").getFirst().path("completedAt").asString()).isEqualTo(T0.toString().replace("Z",".000Z"));
        assertThat(count("select count(*) from xp_events where user_id='"+a.user()+"'")).isEqualTo(1);
        assertThat(count("select consumed from xp_daily_budgets where user_id='"+a.user()+"' and module='tasks'")).isEqualTo(8);
        // Both clients converge on the same entities through the snapshot.
        var manifest=call("POST","sync/snapshots",b.token(),Json.id(),"{}",201);
        var page=call("GET","sync/snapshots/"+manifest.path("snapshotId").asString()+"?cursor="+manifest.path("firstPageCursor").asString(),b.token(),null,null,200);
        var tasks=StreamSupport.stream(page.path("entities").spliterator(),false).filter(e->e.path("kind").asString().equals("task")).toList();
        assertThat(tasks).hasSize(1);assertThat(tasks.getFirst().at("/value/status").asString()).isEqualTo("done");
    }

    @Test void aRequiredXpFailureRollsBackTheTaskReceiptAndFeed() throws Exception {
        var client=account("tasks-rollback");String task=Json.id();
        push(client,client.op(Json.id(),T0.minusSeconds(60),create(task,"low",T0.minusSeconds(60))));
        String completion=client.op(Json.id(),T0,complete(task,T0,"2026-11-16"));
        int receipts=count("select count(*) from sync_operation_receipts where user_id='"+client.user()+"'"),feed=count("select count(*) from sync_changes where user_id='"+client.user()+"'");
        try(var connection=owner();var statement=connection.createStatement()) {
            statement.execute("CREATE FUNCTION test_fail_task_xp() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.user_id='"+client.user()+"'::uuid THEN RAISE EXCEPTION 'test storage failure'; END IF; RETURN NEW; END $$; CREATE TRIGGER test_fail_task_xp BEFORE INSERT ON xp_events FOR EACH ROW EXECUTE FUNCTION test_fail_task_xp()");
            try {call("POST","sync/push",client.token(),Json.id(),"{\"operations\":["+completion+"]}",503);}
            finally {statement.execute("DROP TRIGGER test_fail_task_xp ON xp_events; DROP FUNCTION test_fail_task_xp()");}
        }
        assertThat(count("select count(*) from tasks where user_id='"+client.user()+"' and status='todo'")).isEqualTo(1);
        assertThat(count("select count(*) from sync_operation_receipts where user_id='"+client.user()+"'")).isEqualTo(receipts);
        assertThat(count("select count(*) from sync_changes where user_id='"+client.user()+"'")).isEqualTo(feed);
        var retry=push(client,completion);
        assertThat(status(retry)).isEqualTo("accepted");
        assertThat(retry.at("/results/0/replayed").asBoolean()).isFalse();
        assertThat(kind(retry,"xpGrant")).hasSize(1);
    }

    @Test void anotherAccountCannotReadCompleteOrUncompleteATask() throws Exception {
        var a=account("tasks-owner");var b=account("tasks-intruder");String task=Json.id();
        push(a,a.op(Json.id(),T0.minusSeconds(60),create(task,"high",T0.minusSeconds(60))),a.op(Json.id(),T0,complete(task,T0,"2026-11-16")));
        assertThat(error(push(b,b.op(Json.id(),T0,uncomplete(task))))).isEqualTo("resource_inaccessible");
        assertThat(error(push(b,b.op(Json.id(),T0,complete(task,T0,"2026-11-16"))))).isEqualTo("resource_inaccessible");
        assertThat(count("select count(*) from tasks where user_id='"+a.user()+"' and status='done'")).isEqualTo(1);
        assertThat(count("select count(*) from xp_events where user_id='"+a.user()+"' and active")).isEqualTo(1);
        assertThat(count("select count(*) from xp_events where user_id='"+b.user()+"'")).isZero();
        // Pull and snapshot of B carry nothing of A.
        var manifest=call("POST","sync/snapshots",b.token(),Json.id(),"{}",201);
        var page=call("GET","sync/snapshots/"+manifest.path("snapshotId").asString()+"?cursor="+manifest.path("firstPageCursor").asString(),b.token(),null,null,200);
        assertThat(page.toString()).doesNotContain(task);
        var pull=call("GET","sync/pull?cursor="+page.path("pullCursor").asString(),b.token(),null,null,200);
        assertThat(pull.toString()).doesNotContain(task);
        // RLS: B's transaction setting sees zero rows of A even without a user filter.
        try(var domain=DriverManager.getConnection(POSTGRES.getJdbcUrl(),"ritmo_domain","test-domain")) {
            domain.setAutoCommit(false);
            try(var setting=domain.prepareStatement("select set_config('app.user_id',?,true)")) {setting.setString(1,b.user());setting.execute();}
            try(var statement=domain.createStatement();var rows=statement.executeQuery("select count(*) from tasks where id='"+task+"'")) {rows.next();assertThat(rows.getInt(1)).isZero();}
            try(var statement=domain.createStatement();var rows=statement.executeQuery("select count(*) from xp_events where source_id='"+task+"'")) {rows.next();assertThat(rows.getInt(1)).isZero();}
            domain.rollback();
        }
    }

    @Test void acknowledgingAnOperationOnAnAccountWith5000TasksCarriesOnlyItsRevision() throws Exception {
        var client=account("tasks-volume");String task=Json.id();
        push(client,client.op(Json.id(),T0.minusSeconds(60),create(task,"none",T0.minusSeconds(60))));
        try(var connection=owner();var statement=connection.createStatement()) {
            statement.execute("insert into tasks(user_id,id,title,created_at,updated_at,revision) select '"+client.user()
                +"'::uuid,gen_random_uuid(),'Tarefa '||n,now(),now(),1 from generate_series(1,5000) n");
        }
        // Measured (issue 03): the ack filters task projections by revision in SQL instead of rebuilding 5,000 per operation.
        long started=System.nanoTime();
        var done=push(client,client.op(Json.id(),T0,complete(task,T0,"2026-11-16")));
        long elapsed=(System.nanoTime()-started)/1_000_000;
        System.out.println("tasks.ack.5000.ms="+elapsed);
        assertThat(kind(done,"task")).hasSize(1);
        assertThat(done.at("/results/0/projections").size()).isLessThanOrEqualTo(6);
        assertThat(elapsed).isLessThan(5000);
    }
}
