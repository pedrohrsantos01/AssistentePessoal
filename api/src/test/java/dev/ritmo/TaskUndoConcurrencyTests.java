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
import java.util.List;
import java.util.concurrent.CompletableFuture;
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

/**
 * Issue 08 of slice 6: undoing the completion of an occurrence whose successor exists (REQ-TAR-005b, Q102, Q195, Q196,
 * REQ-GAM-003a, edge case 13), through HTTP against a real Postgres, including the race between two devices.
 */
@SpringBootTest(webEnvironment=SpringBootTest.WebEnvironment.RANDOM_PORT)
class TaskUndoConcurrencyTests {
    static final PostgreSQLContainer POSTGRES=new PostgreSQLContainer("postgres@sha256:5a5a84b19854a9ffaa54082c166ff4ec27473a361e496e5ea167f298f2da9722");
    // 2026-11-16 (Monday) 12:00 in São Paulo.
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

    private HttpResponse<String> send(String method,String path,String token,String key,String body) throws Exception {
        var request=HttpRequest.newBuilder(URI.create("http://127.0.0.1:"+port+"/api/v1/"+path))
            .header("Content-Type","application/json").header("X-Ritmo-Protocol","m1.1").header("X-App-Version","0.1.0");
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
        synchronized String op(String operationId,Instant occurredAt,String command) {
            return "{\"operationId\":\""+operationId+"\",\"deviceId\":\""+device+"\",\"clientSequence\":"+(++sequence[0])
                +",\"occurredAt\":\""+occurredAt+"\",\"dependsOn\":[],\"command\":"+command+"}";
        }
    }
    /** A new account whose profile is in São Paulo, the context every command of these tests carries. */
    private Client account(String prefix) throws Exception {
        String device=Json.id();
        var session=call("POST","auth/register",null,Json.id(),"{\"email\":\""+prefix+Json.id()+"@example.test\",\"password\":\"fixture-password\",\"displayName\":\"Pessoa\",\"deviceId\":\""+device+"\"}",201);
        var client=new Client(session.path("accountId").asString(),session.path("accessToken").asString(),device,new int[]{0});
        push(client,client.op(Json.id(),T0.minusSeconds(3600),"{\"type\":\"profile.setOnboarding\",\"timeContext\":"+CONTEXT+",\"completed\":true,\"analyticsConsent\":false}"));
        return client;
    }
    private Client device(Client account) {return new Client(account.user(),account.token(),Json.id(),new int[]{0});}
    private JsonNode push(Client client,String... operations) throws Exception {
        return call("POST","sync/push",client.token(),Json.id(),"{\"operations\":["+String.join(",",operations)+"]}",200);
    }
    static String create(String task,Instant createdAt) {
        return "{\"type\":\"task.create\",\"taskId\":\""+task+"\",\"title\":\"Regar plantas\",\"notes\":\"Varanda\",\"priority\":\"high\","
            +"\"dueDate\":null,\"dueAt\":null,\"parentId\":null,\"tagIds\":[],\"reminderEnabled\":true,\"sortOrder\":0,\"createdAt\":\""+createdAt+"\"}";
    }
    /** First occurrence of a new series (task.create with the series data), due on the anchor. */
    static String occurrence(String task,String series,String rrule,String anchor,String due,Instant createdAt) {
        return create(task,createdAt).replace(due.contains("T")?"\"dueAt\":null":"\"dueDate\":null",(due.contains("T")?"\"dueAt\":\"":"\"dueDate\":\"")+due+"\"")
            .replace("}",",\"series\":{\"seriesId\":\""+series+"\",\"rrule\":\""+rrule+"\",\"anchorDate\":\""+anchor+"\"}}");
    }
    static String complete(String task,Instant completedAt,String day,String successor,String... subtasks) {
        return "{\"type\":\"task.complete\",\"taskId\":\""+task+"\",\"completedAt\":\""+completedAt+"\",\"dayKey\":\""+day+"\",\"timeContext\":"+CONTEXT
            +",\"successorTaskId\":"+(successor==null?"null":"\""+successor+"\"")+",\"successorSubtaskIds\":"+ids(subtasks)+"}";
    }
    static String skip(String task,String successor) {
        return "{\"type\":\"task.skipOccurrence\",\"taskId\":\""+task+"\",\"timeContext\":"+CONTEXT+",\"successorTaskId\":"
            +(successor==null?"null":"\""+successor+"\"")+",\"successorSubtaskIds\":[]}";
    }
    static String split(String task,String series,String rrule,String anchor) {
        return "{\"type\":\"series.split\",\"taskId\":\""+task+"\",\"seriesId\":\""+series+"\",\"rrule\":\""+rrule+"\",\"anchorDate\":\""+anchor+"\"}";
    }
    static String end(String series) {return "{\"type\":\"series.end\",\"seriesId\":\""+series+"\"}";}
    static String patch(String task,String fields) {return "{\"type\":\"task.patch\",\"taskId\":\""+task+"\",\"patch\":{"+fields+"}}";}
    static String ids(String... values) {
        return "["+String.join(",",java.util.Arrays.stream(values).map(v->"\""+v+"\"").toList())+"]";
    }
    static List<JsonNode> kind(JsonNode result,String kind) {
        return StreamSupport.stream(result.at("/results/0/projections").spliterator(),false).filter(e->e.path("kind").asString().equals(kind)).map(e->e.path("value")).toList();
    }
    static JsonNode task(JsonNode result,String id) {
        return kind(result,"task").stream().filter(t->t.path("taskId").asString().equals(id)).findFirst().orElseThrow();
    }
    static String status(JsonNode result) {return result.at("/results/0/receipt/status").asString();}
    static String error(JsonNode result) {return result.at("/results/0/receipt/error/code").asString();}
    private Connection owner() throws SQLException {return DriverManager.getConnection(POSTGRES.getJdbcUrl(),POSTGRES.getUsername(),POSTGRES.getPassword());}
    private int count(String query) throws SQLException {
        try(var connection=owner();var statement=connection.createStatement();var rows=statement.executeQuery(query)) {rows.next();return rows.getInt(1);}
    }
    /** Open occurrences visible to the person: a withdrawn successor is not one (Q195). */
    private int open(String user,String series) throws SQLException {
        return count("select count(*) from tasks where user_id='"+user+"' and series_id='"+series+"' and status in ('todo','doing') and deleted_at is null and withdrawn_at is null");
    }
    private List<JsonNode> snapshot(Client client,String kind) throws Exception {
        var manifest=call("POST","sync/snapshots",client.token(),Json.id(),"{}",201);
        var page=call("GET","sync/snapshots/"+manifest.path("snapshotId").asString()+"?cursor="+manifest.path("firstPageCursor").asString(),client.token(),null,null,200);
        return StreamSupport.stream(page.path("entities").spliterator(),false).filter(e->e.path("kind").asString().equals(kind)).map(e->e.path("value")).toList();
    }


    static String uncomplete(String task) {return "{\"type\":\"task.uncomplete\",\"taskId\":\""+task+"\"}";}
    private int activeXp(String user) throws SQLException {return count("select count(*) from xp_events where user_id='"+user+"' and active");}
    private boolean withdrawn(String user,String task) throws SQLException {
        return count("select count(*) from tasks where user_id='"+user+"' and id='"+task+"' and withdrawn_at is not null")==1;
    }
    private String taskStatus(String user,String task) throws SQLException {
        try(var connection=owner();var statement=connection.createStatement();var rows=statement.executeQuery("select status from tasks where user_id='"+user+"' and id='"+task+"'")) {
            rows.next();return rows.getString(1);
        }
    }
    /** Each position of the series is held by one row at most, and at most one occurrence is open, in any replay. */
    private void noDuplicatePosition(String user,String series) throws SQLException {
        assertThat(count("select count(*) from (select series_position from tasks where user_id='"+user+"' and series_id='"+series+"' group by series_position having count(*)>1) d")).isZero();
        assertThat(open(user,series)).isLessThanOrEqualTo(1);
    }
    /** A daily series whose template has one subtask; the first occurrence completed at T0 generated `ids[1]` (+ `ids[2]`). */
    private String[] completedOccurrence(Client client) throws Exception {
        String first=Json.id(),child=Json.id(),series=Json.id(),second=Json.id(),secondChild=Json.id();
        push(client,client.op(Json.id(),T0.minusSeconds(120),create(first,T0.minusSeconds(120)).replace("\"dueDate\":null","\"dueDate\":\"2026-11-16\"")),
            client.op(Json.id(),T0.minusSeconds(120),create(child,T0.minusSeconds(120)).replace("\"parentId\":null","\"parentId\":\""+first+"\"")));
        assertThat(status(push(client,client.op(Json.id(),T0.minusSeconds(60),split(first,series,"FREQ=DAILY","2026-11-16"))))).isEqualTo("accepted");
        var done=push(client,client.op(Json.id(),T0,complete(first,T0,"2026-11-16",second,secondChild)));
        assertThat(status(done)).isEqualTo("accepted");
        assertThat(task(done,second).path("withdrawnAt").isNull()).isTrue();
        return new String[]{first,second,secondChild,series};
    }

    // REQ-TAR-005b, Q195, REQ-GAM-003a: an untouched successor is withdrawn; redo restores the same row, id and position.
    @Test void undoWithdrawsTheUntouchedSuccessorAndRedoRestoresIt() throws Exception {
        var client=account("undo-withdraw");var other=device(client);var ids=completedOccurrence(client);
        String first=ids[0],second=ids[1],secondChild=ids[2],series=ids[3];
        assertThat(activeXp(client.user())).isEqualTo(1);
        CLOCK.now=T0.plusSeconds(600);
        String undo=client.op(Json.id(),T0.plusSeconds(600),uncomplete(first));
        var undone=push(client,undo);
        assertThat(status(undone)).isEqualTo("accepted");
        assertThat(task(undone,first).path("status").asString()).isEqualTo("todo");
        assertThat(task(undone,second).path("withdrawnAt").isString()).isTrue();
        assertThat(task(undone,secondChild).path("withdrawnAt").isString()).isTrue();
        // No tombstone: the withdrawal is a series transition, not a deletion.
        assertThat(kind(undone,"tombstone")).isEmpty();
        assertThat(count("select count(*) from sync_deleted_ids where user_id='"+client.user()+"'")).isZero();
        // Within 24 h of the granting completion the XP is reverted (REQ-TAR-004, Q196).
        assertThat(activeXp(client.user())).isZero();
        assertThat(open(client.user(),series)).isEqualTo(1);
        // Replaying the undo, or another undo of the same occurrence, changes nothing.
        assertThat(push(client,undo).at("/results/0/replayed").asBoolean()).isTrue();
        assertThat(status(push(other,other.op(Json.id(),T0.plusSeconds(600),uncomplete(first))))).isEqualTo("accepted");
        assertThat(withdrawn(client.user(),second)).isTrue();
        // A withdrawn successor is out of reach until the redo.
        assertThat(error(push(other,other.op(Json.id(),T0.plusSeconds(600),patch(second,"\"title\":\"Outra\""))))).isEqualTo("resource_inaccessible");
        assertThat(error(push(other,other.op(Json.id(),T0.plusSeconds(600),complete(secondChild,T0.plusSeconds(600),"2026-11-16",null))))).isEqualTo("resource_inaccessible");
        // Redo with the ids of the withdrawn successor: the same row comes back, still untouched, and the grant is restored.
        CLOCK.now=T0.plusSeconds(700);
        String redo=client.op(Json.id(),T0.plusSeconds(700),complete(first,T0.plusSeconds(700),"2026-11-16",second,secondChild));
        var redone=push(client,redo);
        assertThat(status(redone)).isEqualTo("accepted");
        assertThat(task(redone,second).path("withdrawnAt").isNull()).isTrue();
        assertThat(task(redone,second).path("generatedUntouched").asBoolean()).isTrue();
        assertThat(task(redone,second).path("seriesPosition").asInt()).isEqualTo(2);
        assertThat(task(redone,secondChild).path("withdrawnAt").isNull()).isTrue();
        assertThat(activeXp(client.user())).isEqualTo(1);
        assertThat(count("select count(*) from xp_events where user_id='"+client.user()+"'")).isEqualTo(1);
        assertThat(push(client,redo).at("/results/0/replayed").asBoolean()).isTrue();
        // Undo again, then a redo from a device that projected another successor id: reconciled onto the same row.
        CLOCK.now=T0.plusSeconds(800);
        assertThat(status(push(client,client.op(Json.id(),T0.plusSeconds(800),uncomplete(first))))).isEqualTo("accepted");
        String foreign=Json.id();
        var reconciled=push(other,other.op(Json.id(),T0.plusSeconds(800),complete(first,T0.plusSeconds(800),"2026-11-16",foreign,Json.id())));
        assertThat(status(reconciled)).isEqualTo("reconciled");
        assertThat(withdrawn(client.user(),second)).isFalse();
        assertThat(count("select count(*) from tasks where user_id='"+client.user()+"' and id='"+foreign+"'")).isZero();
        assertThat(count("select count(*) from tasks where user_id='"+client.user()+"' and series_id='"+series+"'")).isEqualTo(2);
        assertThat(activeXp(client.user())).isEqualTo(1);
        noDuplicatePosition(client.user(),series);
    }

    // REQ-TAR-004 / Q196: after 24 h of the granting completion the undo keeps the XP; the redo adds nothing.
    @Test void undoAfter24HoursWithdrawsTheSuccessorButKeepsTheXp() throws Exception {
        var client=account("undo-late");var ids=completedOccurrence(client);
        Instant late=T0.plusSeconds(25*3600);CLOCK.now=late;
        var undone=push(client,client.op(Json.id(),late,uncomplete(ids[0])));
        assertThat(status(undone)).isEqualTo("accepted");
        assertThat(withdrawn(client.user(),ids[1])).isTrue();
        assertThat(activeXp(client.user())).isEqualTo(1);
        var redone=push(client,client.op(Json.id(),late,complete(ids[0],late,"2026-11-17",ids[1],ids[2])));
        assertThat(status(redone)).isEqualTo("accepted");
        assertThat(withdrawn(client.user(),ids[1])).isFalse();
        assertThat(activeXp(client.user())).isEqualTo(1);
        assertThat(count("select count(*) from xp_events where user_id='"+client.user()+"'")).isEqualTo(1);
        noDuplicatePosition(client.user(),ids[3]);
    }

    // Edge case 13, Q102: any user intervention on the successor refuses the undo; later work and XP stay.
    @Test void anyTouchOnTheSuccessorRefusesTheUndo() throws Exception {
        var touches=new java.util.LinkedHashMap<String,java.util.function.Function<String[],String>>();
        touches.put("title",ids->patch(ids[1],"\"title\":\"Regar só hoje\""));
        touches.put("status",ids->patch(ids[1],"\"status\":\"doing\""));
        touches.put("complete",ids->complete(ids[1],T0.plusSeconds(60),"2026-11-16",Json.id(),Json.id()));
        touches.put("skip",ids->skip(ids[1],Json.id()));
        touches.put("delete",ids->"{\"type\":\"task.delete\",\"taskId\":\""+ids[1]+"\"}");
        touches.put("subtask-complete",ids->complete(ids[2],T0.plusSeconds(60),"2026-11-16",null));
        touches.put("subtask-patch",ids->patch(ids[2],"\"title\":\"Outra\""));
        touches.put("subtask-create",ids->create(Json.id(),T0.plusSeconds(60)).replace("\"parentId\":null","\"parentId\":\""+ids[1]+"\""));
        for(var touch:touches.entrySet()) {
            var client=account("undo-touch-"+touch.getKey());var ids=completedOccurrence(client);
            CLOCK.now=T0.plusSeconds(120);
            assertThat(status(push(client,client.op(Json.id(),T0.plusSeconds(60),touch.getValue().apply(ids))))).as(touch.getKey()).isIn("accepted","reconciled");
            int xp=activeXp(client.user());
            var refused=push(client,client.op(Json.id(),T0.plusSeconds(120),uncomplete(ids[0])));
            assertThat(error(refused)).as(touch.getKey()).isEqualTo("successor_in_use");
            assertThat(taskStatus(client.user(),ids[0])).as(touch.getKey()).isEqualTo("done");
            assertThat(withdrawn(client.user(),ids[1])).as(touch.getKey()).isFalse();
            assertThat(activeXp(client.user())).as(touch.getKey()).isEqualTo(xp);
            noDuplicatePosition(client.user(),ids[3]);
        }
    }

    /** One step of the race: device A undoes the previous occurrence, device B edits or completes the successor. */
    private void race(String name,boolean undoFirst,boolean completes) throws Exception {
        var a=account("undo-race-"+name);var b=device(a);var ids=completedOccurrence(a);CLOCK.now=T0.plusSeconds(300);
        String undo=a.op(Json.id(),T0.plusSeconds(300),uncomplete(ids[0]));
        String touch=b.op(Json.id(),T0.plusSeconds(300),completes?complete(ids[1],T0.plusSeconds(300),"2026-11-16",Json.id(),Json.id()):patch(ids[1],"\"title\":\"Editada\""));
        JsonNode undone,touched;
        if(undoFirst) {undone=push(a,undo);touched=push(b,touch);} else {touched=push(b,touch);undone=push(a,undo);}
        if(undoFirst) {
            assertThat(status(undone)).as(name).isEqualTo("accepted");
            // B's intent on the withdrawn successor becomes a recoverable rejection; B incorporates the canonical state.
            assertThat(error(touched)).as(name).isEqualTo("resource_inaccessible");
            assertThat(taskStatus(a.user(),ids[0])).as(name).isEqualTo("todo");
            assertThat(withdrawn(a.user(),ids[1])).as(name).isTrue();
            assertThat(activeXp(a.user())).as(name).isZero();
        } else {
            assertThat(status(touched)).as(name).isEqualTo("accepted");
            assertThat(error(undone)).as(name).isEqualTo("successor_in_use");
            assertThat(taskStatus(a.user(),ids[0])).as(name).isEqualTo("done");
            assertThat(withdrawn(a.user(),ids[1])).as(name).isFalse();
            assertThat(activeXp(a.user())).as(name).isEqualTo(completes?2:1);
        }
        // Receipts are stable: replaying either intent returns the original result.
        var replayUndo=push(a,undo);var replayTouch=push(b,touch);
        assertThat(replayUndo.at("/results/0/replayed").asBoolean()).as(name).isTrue();
        assertThat(replayTouch.at("/results/0/replayed").asBoolean()).as(name).isTrue();
        assertThat(replayUndo.at("/results/0/receipt/status").asString()).isEqualTo(undone.at("/results/0/receipt/status").asString());
        assertThat(replayTouch.at("/results/0/receipt/status").asString()).isEqualTo(touched.at("/results/0/receipt/status").asString());
        noDuplicatePosition(a.user(),ids[3]);
    }

    // REQ-TAR-005b concurrency test: both arrival orders, for an edit and for a completion of the successor.
    @Test void undoRacingAnEditOrCompletionConvergesInBothOrders() throws Exception {
        race("undo-edit",true,false);
        race("edit-undo",false,false);
        race("undo-complete",true,true);
        race("complete-undo",false,true);
    }

    // Two real concurrent requests: exactly one wins, the other is a recoverable rejection, and state and XP agree.
    @Test void simultaneousUndoAndCompletionOfTheSuccessorKeepOneOutcome() throws Exception {
        for(int round=0;round<3;round++) {
            var a=account("undo-parallel");var b=device(a);var ids=completedOccurrence(a);CLOCK.now=T0.plusSeconds(300);
            String undo=a.op(Json.id(),T0.plusSeconds(300),uncomplete(ids[0]));
            String touch=b.op(Json.id(),T0.plusSeconds(300),complete(ids[1],T0.plusSeconds(300),"2026-11-16",Json.id(),Json.id()));
            var left=CompletableFuture.supplyAsync(()->{try {return push(a,undo);} catch(Exception e) {throw new IllegalStateException(e);}});
            var right=CompletableFuture.supplyAsync(()->{try {return push(b,touch);} catch(Exception e) {throw new IllegalStateException(e);}});
            var undone=left.join();var touched=right.join();
            if(status(undone).equals("accepted")) {
                assertThat(error(touched)).isEqualTo("resource_inaccessible");
                assertThat(withdrawn(a.user(),ids[1])).isTrue();
                assertThat(activeXp(a.user())).isZero();
            } else {
                assertThat(error(undone)).isEqualTo("successor_in_use");
                assertThat(status(touched)).isEqualTo("accepted");
                assertThat(taskStatus(a.user(),ids[0])).isEqualTo("done");
                assertThat(activeXp(a.user())).isEqualTo(2);
            }
            noDuplicatePosition(a.user(),ids[3]);
        }
    }

    // CLAUDE §5 layer 3: B can neither undo A's completion nor redo it over A's withdrawn successor.
    @Test void anotherAccountCannotUndoOrRedoAnotherAccountsOccurrence() throws Exception {
        var a=account("undo-leak-a");var b=account("undo-leak-b");var ids=completedOccurrence(a);
        assertThat(error(push(b,b.op(Json.id(),T0,uncomplete(ids[0]))))).isEqualTo("resource_inaccessible");
        assertThat(withdrawn(a.user(),ids[1])).isFalse();
        assertThat(status(push(a,a.op(Json.id(),T0,uncomplete(ids[0]))))).isEqualTo("accepted");
        assertThat(error(push(b,b.op(Json.id(),T0,complete(ids[0],T0,"2026-11-16",ids[1],ids[2]))))).isEqualTo("resource_inaccessible");
        assertThat(withdrawn(a.user(),ids[1])).isTrue();
        assertThat(snapshot(b,"task")).isEmpty();
        assertThat(snapshot(a,"task").stream().filter(t->t.path("taskId").asString().equals(ids[1])).findFirst().orElseThrow().path("withdrawnAt").isString()).isTrue();
    }
}
