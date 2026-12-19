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
 * Issue 07 of slice 6: recurring task series end to end through HTTP (REQ-TAR-005/005a, Q102–Q106, Q177, Q193, Q194):
 * one open occurrence, successor in the completion transaction, skip, split, end and account isolation.
 */
@SpringBootTest(webEnvironment=SpringBootTest.WebEnvironment.RANDOM_PORT)
class TaskSeriesTests {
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
    /** Q237: canceling an occurrence carries the time context and the successor id, like "pular esta". */
    static String cancel(String task,String successor) {
        return "{\"type\":\"task.patch\",\"taskId\":\""+task+"\",\"patch\":{\"status\":\"canceled\"},\"timeContext\":"+CONTEXT
            +",\"successorTaskId\":\""+successor+"\",\"successorSubtaskIds\":[]}";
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
    private int open(String user,String series) throws SQLException {
        return count("select count(*) from tasks where user_id='"+user+"' and series_id='"+series+"' and status in ('todo','doing') and deleted_at is null and withdrawn_at is null");
    }
    private List<JsonNode> snapshot(Client client,String kind) throws Exception {
        var manifest=call("POST","sync/snapshots",client.token(),Json.id(),"{}",201);
        var page=call("GET","sync/snapshots/"+manifest.path("snapshotId").asString()+"?cursor="+manifest.path("firstPageCursor").asString(),client.token(),null,null,200);
        return StreamSupport.stream(page.path("entities").spliterator(),false).filter(e->e.path("kind").asString().equals(kind)).map(e->e.path("value")).toList();
    }

    // Edge cases 2 and 4, Q102, Q104, Q193: the successor inherits the template with reopened subtasks; "só esta" stays put.
    @Test void completingAnOccurrenceGeneratesOneSuccessorFromTheTemplate() throws Exception {
        var client=account("series-template");String first=Json.id(),child=Json.id(),tag=Json.id(),series=Json.id();
        String second=Json.id(),secondChild=Json.id(),third=Json.id(),thirdChild=Json.id();
        push(client,client.op(Json.id(),T0.minusSeconds(120),"{\"type\":\"tag.create\",\"tagId\":\""+tag+"\",\"name\":\"Casa\",\"colorToken\":null}"),
            client.op(Json.id(),T0.minusSeconds(120),create(first,T0.minusSeconds(120)).replace("\"dueAt\":null","\"dueAt\":\"2026-11-16T12:30:00Z\"")
                .replace("\"tagIds\":[]","\"tagIds\":[\""+tag+"\"]")),
            client.op(Json.id(),T0.minusSeconds(120),create(child,T0.minusSeconds(120)).replace("\"parentId\":null","\"parentId\":\""+first+"\"")));
        // The recurrence is set on edit: the task becomes position 1 of a new series and its state is the template.
        var made=push(client,client.op(Json.id(),T0.minusSeconds(60),split(first,series,"FREQ=DAILY;COUNT=3","2026-11-16")));
        assertThat(status(made)).isEqualTo("accepted");
        var template=kind(made,"taskSeries").getFirst();
        assertThat(template.path("templateTitle").asString()).isEqualTo("Regar plantas");
        assertThat(template.path("templateDueTime").asString()).isEqualTo("09:30");
        assertThat(template.path("templateSubtasks").get(0).asString()).isEqualTo("Regar plantas");
        assertThat(template.path("templateTagIds").get(0).asString()).isEqualTo(tag);
        assertThat(template.path("count").asInt()).isEqualTo(3);
        assertThat(task(made,first).path("seriesPosition").asInt()).isEqualTo(1);
        push(client,client.op(Json.id(),T0,complete(child,T0,"2026-11-16",null)));
        // Edge case 2: completed before the deadline of tomorrow's occurrence, the next one still follows the scheduled date.
        var done=push(client,client.op(Json.id(),T0,complete(first,T0,"2026-11-16",second,secondChild)));
        assertThat(status(done)).isEqualTo("accepted");
        var successor=task(done,second);
        assertThat(successor.path("seriesPosition").asInt()).isEqualTo(2);
        assertThat(successor.path("dueAt").asString()).startsWith("2026-11-17T12:30:00");
        assertThat(successor.path("generatedUntouched").asBoolean()).isTrue();
        assertThat(successor.path("priority").asString()).isEqualTo("high");
        assertThat(successor.path("notes").asString()).isEqualTo("Varanda");
        assertThat(successor.path("tagIds").get(0).asString()).isEqualTo(tag);
        assertThat(task(done,secondChild).path("status").asString()).isEqualTo("todo");
        assertThat(task(done,secondChild).path("parentId").asString()).isEqualTo(second);
        assertThat(open(client.user(),series)).isEqualTo(1);
        // XP of each occurrence is its own grant (source_id = the occurrence).
        assertThat(kind(done,"xpGrant").getFirst().path("sourceId").asString()).isEqualTo(first);
        // "Só esta": the patch changes only this occurrence and clears generated_untouched (Q102, Q103).
        CLOCK.now=T0.plusSeconds(600);
        var only=push(client,client.op(Json.id(),T0,patch(second,"\"title\":\"Regar só hoje\"")));
        assertThat(task(only,second).path("generatedUntouched").asBoolean()).isFalse();
        var last=push(client,client.op(Json.id(),T0.plusSeconds(60),complete(second,T0.plusSeconds(60),"2026-11-16",third,thirdChild)));
        assertThat(task(last,third).path("title").asString()).isEqualTo("Regar plantas");
        assertThat(task(last,third).path("seriesPosition").asInt()).isEqualTo(3);
        assertThat(count("select count(*) from xp_events where user_id='"+client.user()+"' and source_id='"+second+"'")).isEqualTo(1);
        // COUNT=3 reached: the last completion generates nothing (the client id is unused).
        var finished=push(client,client.op(Json.id(),T0.plusSeconds(120),complete(third,T0.plusSeconds(120),"2026-11-16",Json.id())));
        assertThat(status(finished)).isEqualTo("accepted");
        assertThat(open(client.user(),series)).isZero();
        assertThat(count("select count(*) from tasks where user_id='"+client.user()+"' and series_id='"+series+"'")).isEqualTo(3);
    }

    // Edge case 3, accumulation, REQ-TAR-005a and Q198: overdue positions are skipped and consume COUNT.
    @Test void anOverdueDailyIsOneOccurrenceAndItsCompletionSkipsTheMissedPositions() throws Exception {
        var client=account("series-overdue");String first=Json.id(),series=Json.id(),next=Json.id();
        push(client,client.op(Json.id(),T0.minusSeconds(60),occurrence(first,series,"FREQ=DAILY;COUNT=12","2026-11-05","2026-11-05",T0.minusSeconds(60))));
        // Ten days without completing a daily task: one overdue occurrence, never ten.
        assertThat(count("select count(*) from tasks where user_id='"+client.user()+"' and series_id='"+series+"'")).isEqualTo(1);
        var done=push(client,client.op(Json.id(),T0,complete(first,T0,"2026-11-16",next)));
        // Positions 2..11 (5th to 15th) are before today and consumed; position 12 is today.
        assertThat(task(done,next).path("seriesPosition").asInt()).isEqualTo(12);
        assertThat(task(done,next).path("dueDate").asString()).isEqualTo("2026-11-16");
        CLOCK.now=T0.plusSeconds(600);
        var finished=push(client,client.op(Json.id(),T0.plusSeconds(60),complete(next,T0.plusSeconds(60),"2026-11-16",Json.id())));
        assertThat(status(finished)).isEqualTo("accepted");
        assertThat(open(client.user(),series)).isZero();
    }

    // Edge case 15, Q106, Q177: skipping keeps the position as skipped, without XP, and consumes COUNT.
    @Test void skippingConsumesThePositionWithoutXpAndGeneratesTheNext() throws Exception {
        var client=account("series-skip");var other=device(client);String first=Json.id(),series=Json.id(),next=Json.id();
        push(client,client.op(Json.id(),T0.minusSeconds(60),occurrence(first,series,"FREQ=WEEKLY;COUNT=2","2026-11-16","2026-11-16",T0.minusSeconds(60))));
        var skipped=push(client,client.op(Json.id(),T0,skip(first,next)));
        assertThat(status(skipped)).isEqualTo("accepted");
        assertThat(task(skipped,first).path("status").asString()).isEqualTo("skipped");
        assertThat(task(skipped,next).path("dueDate").asString()).isEqualTo("2026-11-23");
        assertThat(kind(skipped,"xpGrant")).isEmpty();
        assertThat(count("select count(*) from xp_events where user_id='"+client.user()+"'")).isZero();
        // The same skip from another device meets work already done: reconciled, no second successor.
        var again=push(other,other.op(Json.id(),T0,skip(first,Json.id())));
        assertThat(status(again)).isEqualTo("reconciled");
        assertThat(open(client.user(),series)).isEqualTo(1);
        var last=push(client,client.op(Json.id(),T0,skip(next,Json.id())));
        assertThat(status(last)).isEqualTo("accepted");
        assertThat(open(client.user(),series)).isZero();
        assertThat(count("select count(*) from tasks where user_id='"+client.user()+"' and series_id='"+series+"' and status='skipped'")).isEqualTo(2);
    }

    // Q266 (21/11/2026): skip on one device, complete on another offline. The completion is accepted like Q241: the
    // skipped occurrence becomes done with normal XP and no new successor; the series keeps one open occurrence.
    @Test void completingASkippedOccurrenceMarksItDoneWithXpAndGeneratesNoOtherSuccessor() throws Exception {
        var client=account("series-q266");var other=device(client);String first=Json.id(),series=Json.id(),next=Json.id(),late=Json.id();
        push(client,client.op(Json.id(),T0.minusSeconds(60),occurrence(first,series,"FREQ=WEEKLY","2026-11-16","2026-11-16",T0.minusSeconds(60))));
        push(client,client.op(Json.id(),T0,skip(first,next)));
        var done=push(other,other.op(Json.id(),T0,complete(first,T0,"2026-11-16",late)));
        assertThat(status(done)).isEqualTo("accepted");
        assertThat(task(done,first).path("status").asString()).isEqualTo("done");
        assertThat(count("select count(*) from tasks where user_id='"+client.user()+"' and id='"+late+"'")).isZero();
        assertThat(open(client.user(),series)).isEqualTo(1);
        assertThat(count("select count(*) from xp_events where user_id='"+client.user()+"' and source_id='"+first+"' and active")).isEqualTo(1);
    }

    // REQ-TAR-005 / Q194: two devices complete the same occurrence at once; one position, one successor, the other reconciled.
    @Test void concurrentCompletionsOnTwoDevicesNeverDuplicateAPosition() throws Exception {
        var a=account("series-race");var b=device(a);String first=Json.id(),series=Json.id(),fromA=Json.id(),fromB=Json.id();
        push(a,a.op(Json.id(),T0.minusSeconds(60),occurrence(first,series,"FREQ=DAILY","2026-11-16","2026-11-16",T0.minusSeconds(60))));
        String opA=a.op(Json.id(),T0,complete(first,T0,"2026-11-16",fromA)),opB=b.op(Json.id(),T0,complete(first,T0,"2026-11-16",fromB));
        var left=CompletableFuture.supplyAsync(()->{try {return push(a,opA);} catch(Exception e) {throw new IllegalStateException(e);}});
        var right=CompletableFuture.supplyAsync(()->{try {return push(b,opB);} catch(Exception e) {throw new IllegalStateException(e);}});
        var statuses=List.of(status(left.join()),status(right.join()));
        assertThat(statuses).containsExactlyInAnyOrder("accepted","reconciled");
        assertThat(count("select count(*) from tasks where user_id='"+a.user()+"' and series_id='"+series+"' and series_position=2")).isEqualTo(1);
        assertThat(open(a.user(),series)).isEqualTo(1);
        assertThat(count("select count(*) from xp_events where user_id='"+a.user()+"'")).isEqualTo(1);
        // The losing device's local successor never existed on the server: its pending edits are recoverable rejections.
        String loser=statuses.get(0).equals("reconciled")?fromA:fromB;var loserClient=loser.equals(fromA)?a:b;
        assertThat(error(push(loserClient,loserClient.op(Json.id(),T0,patch(loser,"\"title\":\"Outra\""))))).isEqualTo("resource_inaccessible");
        // Replaying either push changes nothing.
        assertThat(push(a,opA).at("/results/0/replayed").asBoolean()).isTrue();
        assertThat(push(b,opB).at("/results/0/replayed").asBoolean()).isTrue();
        assertThat(count("select count(*) from tasks where user_id='"+a.user()+"' and series_id='"+series+"'")).isEqualTo(2);
    }

    // Q103 and edge case 11 (partial): "esta e as próximas" ends the old series and starts a new one with the remaining COUNT.
    @Test void splitEndsTheOldSeriesAndStartsANewOneOnTheCurrentOccurrence() throws Exception {
        var client=account("series-split");String first=Json.id(),series=Json.id(),second=Json.id(),fresh=Json.id(),third=Json.id();
        push(client,client.op(Json.id(),T0.minusSeconds(60),occurrence(first,series,"FREQ=DAILY;COUNT=5","2026-11-16","2026-11-16",T0.minusSeconds(60))
            .replace("\"reminderEnabled\":true","\"reminderEnabled\":false")));
        push(client,client.op(Json.id(),T0,complete(first,T0,"2026-11-16",second)));
        // The client edits the occurrence ("esta e as próximas") and sends the edited rule with 5 - 1 = 4 positions left.
        var edited=push(client,client.op(Json.id(),T0,patch(second,"\"title\":\"Regar e adubar\"")),
            client.op(Json.id(),T0,split(second,fresh,"FREQ=WEEKLY;COUNT=4","2026-11-17")));
        assertThat(edited.at("/results/1/receipt/status").asString()).isEqualTo("accepted");
        assertThat(count("select count(*) from task_series where user_id='"+client.user()+"' and id='"+series+"' and ended_at is not null")).isEqualTo(1);
        assertThat(count("select count(*) from tasks where user_id='"+client.user()+"' and series_id='"+series+"' and status='done'")).isEqualTo(1);
        assertThat(count("select count(*) from tasks where user_id='"+client.user()+"' and id='"+second+"' and series_id='"+fresh+"' and series_position=1")).isEqualTo(1);
        assertThat(count("select count(*) from task_series where user_id='"+client.user()+"' and id='"+fresh+"' and count=4 and template_title='Regar e adubar'")).isEqualTo(1);
        var next=push(client,client.op(Json.id(),T0,complete(second,T0,"2026-11-16",third)));
        assertThat(task(next,third).path("dueDate").asString()).isEqualTo("2026-11-24");
        assertThat(task(next,third).path("reminderEnabled").asBoolean()).isFalse();
        assertThat(task(next,third).path("seriesId").asString()).isEqualTo(fresh);
        assertThat(open(client.user(),series)).isZero();
    }

    // Q106: "excluir a série" ends it; completed occurrences stay in the history; the open one is deleted by the client.
    @Test void endingTheSeriesPreservesCompletedOccurrences() throws Exception {
        var client=account("series-end");String first=Json.id(),series=Json.id(),second=Json.id();
        push(client,client.op(Json.id(),T0.minusSeconds(60),occurrence(first,series,"FREQ=DAILY","2026-11-16","2026-11-16T12:00:00Z",T0.minusSeconds(60))));
        push(client,client.op(Json.id(),T0,complete(first,T0,"2026-11-16",second)));
        var ended=push(client,client.op(Json.id(),T0,end(series)),client.op(Json.id(),T0,"{\"type\":\"task.delete\",\"taskId\":\""+second+"\"}"));
        assertThat(ended.at("/results/0/receipt/status").asString()).isEqualTo("accepted");
        assertThat(kind(ended,"taskSeries").getFirst().path("endedAt").isString()).isTrue();
        assertThat(count("select count(*) from tasks where user_id='"+client.user()+"' and id='"+first+"' and status='done' and deleted_at is null")).isEqualTo(1);
        assertThat(count("select count(*) from xp_events where user_id='"+client.user()+"' and active")).isEqualTo(1);
        assertThat(status(push(client,client.op(Json.id(),T0,end(series))))).isEqualTo("reconciled");
        assertThat(open(client.user(),series)).isZero();
    }

    // A rule without any date (Q222), a deadline off the anchor, a rule outside Q208 and a subtask series are refused.
    @Test void invalidSeriesAreRefused() throws Exception {
        var client=account("series-invalid");String parent=Json.id();
        // 2026-11-15 is a Sunday: the first Monday is after UNTIL, so the series has no position 1.
        assertThat(error(push(client,client.op(Json.id(),T0,occurrence(Json.id(),Json.id(),"FREQ=WEEKLY;BYDAY=MO;UNTIL=20261115","2026-11-15","2026-11-15",T0)))))
            .isEqualTo("validation_failed");
        assertThat(error(push(client,client.op(Json.id(),T0,occurrence(Json.id(),Json.id(),"FREQ=DAILY","2026-11-16","2026-11-17",T0))))).isEqualTo("validation_failed");
        assertThat(error(push(client,client.op(Json.id(),T0,occurrence(Json.id(),Json.id(),"FREQ=MONTHLY;BYDAY=MO","2026-11-16","2026-11-16",T0))))).isEqualTo("validation_failed");
        push(client,client.op(Json.id(),T0,create(parent,T0)));
        assertThat(error(push(client,client.op(Json.id(),T0,split(parent,Json.id(),"FREQ=DAILY","2026-11-16"))))).isEqualTo("validation_failed");
        assertThat(error(push(client,client.op(Json.id(),T0,skip(parent,Json.id()))))).isEqualTo("validation_failed");
    }

    // Auditoria de 18/12/2026: inputs that used to fail the whole push (and so every retry) refuse only their operation.
    @Test void inputsThatOnceBrokeTheWholePushAreRefusedOneByOne() throws Exception {
        var client=account("series-repeated");String first=Json.id(),child=Json.id(),series=Json.id(),repeated=Json.id(),tag=Json.id();
        // The template takes the subtask when the recurrence is set on edit, so the successor has one subtask to create.
        push(client,client.op(Json.id(),T0.minusSeconds(120),create(first,T0.minusSeconds(120)).replace("\"dueDate\":null","\"dueDate\":\"2026-11-16\"")),
            client.op(Json.id(),T0.minusSeconds(120),create(child,T0.minusSeconds(120)).replace("\"parentId\":null","\"parentId\":\""+first+"\"")));
        assertThat(status(push(client,client.op(Json.id(),T0.minusSeconds(60),split(first,series,"FREQ=DAILY","2026-11-16"))))).isEqualTo("accepted");
        // The successor task and its subtask with the same id: refused, and the next operation of the batch still applies.
        var result=push(client,client.op(Json.id(),T0,complete(first,T0,"2026-11-16",repeated,repeated)),
            client.op(Json.id(),T0,"{\"type\":\"tag.create\",\"tagId\":\""+tag+"\",\"name\":\"Casa\",\"colorToken\":null}"));
        assertThat(result.at("/results/0/receipt/status").asString()).isEqualTo("rejected");
        assertThat(error(result)).isEqualTo("validation_failed");
        assertThat(result.at("/results/1/receipt/status").asString()).isEqualTo("accepted");
        assertThat(open(client.user(),series)).isEqualTo(1);
        // A fixed offset or an unknown zone is not a profile time zone: every later command would fail with day_invalid.
        for(String zone:new String[]{"+05:00","Z","Mars/Base"}) {
            var onboarding=push(client,client.op(Json.id(),T0,"{\"type\":\"profile.setOnboarding\",\"timeContext\":{\"timezone\":\""+zone
                +"\",\"dayStartHour\":4},\"completed\":true,\"analyticsConsent\":false}"));
            assertThat(error(onboarding)).as(zone).isEqualTo("validation_failed");
        }
        assertThat(status(push(client,client.op(Json.id(),T0,complete(first,T0,"2026-11-16",Json.id()))))).isEqualTo("accepted");
    }

    // Q222 (16/11/2026): an anchor outside the rule starts the series on the first matching date on or after it; the
    // open occurrence becomes position 1 and its deadline moves there (date-only, or the same local time).
    @Test void anAnchorOutsideTheRuleMovesTheOpenOccurrenceToTheFirstMatchingDate() throws Exception {
        var client=account("series-q222");String dated=Json.id(),datedSeries=Json.id(),timed=Json.id(),timedSeries=Json.id(),next=Json.id();
        // 2026-11-15 is a Sunday.
        var made=push(client,client.op(Json.id(),T0,occurrence(dated,datedSeries,"FREQ=WEEKLY;BYDAY=MO","2026-11-15","2026-11-15",T0)));
        assertThat(status(made)).isEqualTo("accepted");
        assertThat(task(made,dated).path("dueDate").asString()).isEqualTo("2026-11-16");
        assertThat(task(made,dated).path("seriesPosition").asInt()).isEqualTo(1);
        assertThat(kind(made,"taskSeries").getFirst().path("anchorDate").asString()).isEqualTo("2026-11-16");
        var done=push(client,client.op(Json.id(),T0,complete(dated,T0,"2026-11-16",next)));
        assertThat(task(done,next).path("dueDate").asString()).isEqualTo("2026-11-23");
        // Timed, set on an existing task: Sunday 09:30 in São Paulo becomes the 20th at 09:30.
        push(client,client.op(Json.id(),T0,create(timed,T0).replace("\"dueAt\":null","\"dueAt\":\"2026-11-15T12:30:00Z\"")));
        var split=push(client,client.op(Json.id(),T0,split(timed,timedSeries,"FREQ=MONTHLY;BYMONTHDAY=20","2026-11-15")));
        assertThat(status(split)).isEqualTo("accepted");
        assertThat(task(split,timed).path("dueAt").asString()).startsWith("2026-11-20T12:30:00");
        assertThat(kind(split,"taskSeries").getFirst().path("anchorDate").asString()).isEqualTo("2026-11-20");
    }

    // Q237 (16/11/2026): canceling the open occurrence generates the next one, like "pular esta". Reopening the canceled
    // occurrence follows the undo rule (REQ-TAR-005b): the untouched successor is withdrawn, canceling again restores it,
    // and a used successor refuses with successor_in_use. One open occurrence at all times.
    @Test void cancelingTheOpenOccurrenceGeneratesTheNextAndReopeningFollowsTheUndoRule() throws Exception {
        var client=account("series-cancel");var other=device(client);String first=Json.id(),series=Json.id(),next=Json.id();
        push(client,client.op(Json.id(),T0.minusSeconds(60),occurrence(first,series,"FREQ=WEEKLY","2026-11-16","2026-11-16",T0.minusSeconds(60))));
        var canceled=push(client,client.op(Json.id(),T0,cancel(first,next)));
        assertThat(status(canceled)).isEqualTo("accepted");
        assertThat(task(canceled,first).path("status").asString()).isEqualTo("canceled");
        assertThat(task(canceled,next).path("dueDate").asString()).isEqualTo("2026-11-23");
        assertThat(task(canceled,next).path("generatedUntouched").asBoolean()).isTrue();
        assertThat(open(client.user(),series)).isEqualTo(1);
        // The same cancel from another device finds the occurrence already closed: no second successor.
        push(other,other.op(Json.id(),T0,cancel(first,Json.id())));
        assertThat(open(client.user(),series)).isEqualTo(1);
        // Reopening withdraws the untouched successor; canceling again restores the same row.
        var reopened=push(client,client.op(Json.id(),T0,patch(first,"\"status\":\"todo\"")));
        assertThat(status(reopened)).isEqualTo("accepted");
        assertThat(task(reopened,next).path("withdrawnAt").isString()).isTrue();
        assertThat(open(client.user(),series)).isEqualTo(1);
        var again=push(client,client.op(Json.id(),T0,cancel(first,next)));
        assertThat(status(again)).isEqualTo("accepted");
        assertThat(task(again,next).path("withdrawnAt").isNull()).isTrue();
        assertThat(open(client.user(),series)).isEqualTo(1);
        // Once the successor is used, reopening the canceled occurrence is refused and nothing changes.
        push(client,client.op(Json.id(),T0,patch(next,"\"title\":\"Usada\"")));
        assertThat(error(push(client,client.op(Json.id(),T0,patch(first,"\"status\":\"doing\",\"title\":\"Outra\""))))).isEqualTo("successor_in_use");
        assertThat(count("select count(*) from tasks where user_id='"+client.user()+"' and id='"+first+"' and status='canceled' and title='Regar plantas'")).isEqualTo(1);
        assertThat(open(client.user(),series)).isEqualTo(1);
    }

    // Q265 (21/11/2026) over Q263/Q264: skip and cancel near midnight with a device clock 3 min fast. The successor date
    // comes from the instant the device reported (17th, local); the stored createdAt is min(device, acceptance).
    @Test void skipAndCancelNearMidnightWithAFastClockUseTheDeviceDateAndStoreTheAcceptance() throws Exception {
        var client=account("series-q265");String skipped=Json.id(),canceled=Json.id(),first=Json.id(),second=Json.id(),next=Json.id(),other=Json.id();
        // Two overdue daily series from the 10th: the successor is the first position on or after "today".
        push(client,client.op(Json.id(),T0,occurrence(skipped,first,"FREQ=DAILY","2026-11-10","2026-11-10",T0)),
            client.op(Json.id(),T0,occurrence(canceled,second,"FREQ=DAILY","2026-11-10","2026-11-10",T0)));
        // Real time 23:58 of the 16th in São Paulo; the device says 00:01 of the 17th.
        Instant accepted=Instant.parse("2026-11-17T02:58:00Z"),device=Instant.parse("2026-11-17T03:01:00Z");
        CLOCK.now=accepted;
        var skip=push(client,client.op(Json.id(),device,skip(skipped,next)));
        assertThat(status(skip)).isEqualTo("accepted");
        assertThat(task(skip,next).path("dueDate").asString()).isEqualTo("2026-11-17");
        assertThat(Instant.parse(task(skip,next).path("createdAt").asString())).isEqualTo(accepted);
        var cancel=push(client,client.op(Json.id(),device,cancel(canceled,other)));
        assertThat(status(cancel)).isEqualTo("accepted");
        assertThat(task(cancel,other).path("dueDate").asString()).isEqualTo("2026-11-17");
        assertThat(Instant.parse(task(cancel,other).path("createdAt").asString())).isEqualTo(accepted);
    }

    // Q265: beyond 5 min ahead of the acceptance, skip, cancel and undo are refused like create and complete (Q263).
    @Test void skipCancelAndUndoMoreThanFiveMinutesAheadAreRefused() throws Exception {
        var client=account("series-q265-ahead");String first=Json.id(),series=Json.id(),done=Json.id();
        push(client,client.op(Json.id(),T0,occurrence(first,series,"FREQ=DAILY","2026-11-16","2026-11-16",T0)),
            client.op(Json.id(),T0,create(done,T0)),client.op(Json.id(),T0,complete(done,T0,"2026-11-16",null)));
        Instant ahead=T0.plusSeconds(301);
        assertThat(error(push(client,client.op(Json.id(),ahead,skip(first,Json.id()))))).isEqualTo("day_invalid");
        assertThat(error(push(client,client.op(Json.id(),ahead,cancel(first,Json.id()))))).isEqualTo("day_invalid");
        assertThat(error(push(client,client.op(Json.id(),ahead,"{\"type\":\"task.uncomplete\",\"taskId\":\""+done+"\"}")))).isEqualTo("day_invalid");
        assertThat(open(client.user(),series)).isEqualTo(1);
        assertThat(count("select count(*) from tasks where user_id='"+client.user()+"' and id='"+done+"' and status='done'")).isEqualTo(1);
        // Exactly 5 min ahead is still the tolerance.
        assertThat(status(push(client,client.op(Json.id(),T0.plusSeconds(300),skip(first,Json.id()))))).isEqualTo("accepted");
    }

    // Q265: the undo instant is min(device, acceptance), so a device 3 min fast cannot push it past the 24 h window (Q95/Q196).
    @Test void anUndoWithAFastClockRevertsXpAtTheAcceptanceInstant() throws Exception {
        var client=account("series-q265-undo");String task=Json.id();
        push(client,client.op(Json.id(),T0.minusSeconds(60),create(task,T0.minusSeconds(60))),client.op(Json.id(),T0,complete(task,T0,"2026-11-16",null)));
        CLOCK.now=T0.plusSeconds(86400-60);
        var undone=push(client,client.op(Json.id(),T0.plusSeconds(86400+120),"{\"type\":\"task.uncomplete\",\"taskId\":\""+task+"\"}"));
        assertThat(status(undone)).isEqualTo("accepted");
        assertThat(count("select count(*) from xp_events where user_id='"+client.user()+"' and active")).isZero();
    }

    // Q272 (21/11/2026): reopening a done task by task.patch and deleting a done task follow Q263/Q265. Beyond 5 min ahead
    // they are refused; within it the XP reversal happens at min(device, acceptance).
    @Test void reopeningAndDeletingADoneTaskFollowTheClockTolerance() throws Exception {
        var client=account("series-q272");String reopened=Json.id(),deleted=Json.id();
        push(client,client.op(Json.id(),T0.minusSeconds(60),create(reopened,T0.minusSeconds(60))),client.op(Json.id(),T0.minusSeconds(60),create(deleted,T0.minusSeconds(60))),
            client.op(Json.id(),T0,complete(reopened,T0,"2026-11-16",null)),client.op(Json.id(),T0,complete(deleted,T0,"2026-11-16",null)));
        Instant ahead=T0.plusSeconds(301);
        assertThat(error(push(client,client.op(Json.id(),ahead,patch(reopened,"\"status\":\"todo\""))))).isEqualTo("day_invalid");
        assertThat(error(push(client,client.op(Json.id(),ahead,"{\"type\":\"task.delete\",\"taskId\":\""+deleted+"\"}")))).isEqualTo("day_invalid");
        assertThat(count("select count(*) from tasks where user_id='"+client.user()+"' and status='done' and deleted_at is null")).isEqualTo(2);
        // A device 3 min fast at the end of the 24 h window: the reversal uses the acceptance, still inside it.
        CLOCK.now=T0.plusSeconds(86400-60);
        Instant fast=T0.plusSeconds(86400+120);
        assertThat(status(push(client,client.op(Json.id(),fast,patch(reopened,"\"status\":\"doing\""))))).isEqualTo("accepted");
        assertThat(status(push(client,client.op(Json.id(),fast,"{\"type\":\"task.delete\",\"taskId\":\""+deleted+"\"}")))).isEqualTo("accepted");
        assertThat(count("select count(*) from xp_events where user_id='"+client.user()+"' and active")).isZero();
    }

    // Q273 (21/11/2026): done -> canceled by task.patch follows Q272 too.
    @Test void cancelingADoneTaskFollowsTheClockTolerance() throws Exception {
        var client=account("series-q273");String task=Json.id();
        push(client,client.op(Json.id(),T0.minusSeconds(60),create(task,T0.minusSeconds(60))),client.op(Json.id(),T0,complete(task,T0,"2026-11-16",null)));
        assertThat(error(push(client,client.op(Json.id(),T0.plusSeconds(301),patch(task,"\"status\":\"canceled\""))))).isEqualTo("day_invalid");
        assertThat(count("select count(*) from tasks where user_id='"+client.user()+"' and id='"+task+"' and status='done'")).isEqualTo(1);
        CLOCK.now=T0.plusSeconds(86400-60);
        assertThat(status(push(client,client.op(Json.id(),T0.plusSeconds(86400+120),patch(task,"\"status\":\"canceled\""))))).isEqualTo("accepted");
        assertThat(count("select count(*) from xp_events where user_id='"+client.user()+"' and active")).isZero();
    }

    // Q271 (21/11/2026): the tombstone of a deleted series occurrence carries its seriesId and seriesPosition, so a device
    // that receives only the tombstone (after a snapshot) applies the server's undo rule; other tombstones carry neither.
    @Test void theTombstoneOfADeletedOccurrenceCarriesItsSeriesPosition() throws Exception {
        var client=account("series-q271");String first=Json.id(),series=Json.id(),next=Json.id(),plain=Json.id();
        push(client,client.op(Json.id(),T0.minusSeconds(60),occurrence(first,series,"FREQ=DAILY","2026-11-16","2026-11-16",T0.minusSeconds(60))),
            client.op(Json.id(),T0.minusSeconds(60),create(plain,T0.minusSeconds(60))));
        push(client,client.op(Json.id(),T0,complete(first,T0,"2026-11-16",next)));
        push(client,client.op(Json.id(),T0,"{\"type\":\"task.delete\",\"taskId\":\""+next+"\"}"),client.op(Json.id(),T0,"{\"type\":\"task.delete\",\"taskId\":\""+plain+"\"}"));
        var tombstones=snapshot(client,"tombstone");
        var occurrence=tombstones.stream().filter(t->t.path("entityId").asString().equals(next)).findFirst().orElseThrow();
        assertThat(occurrence.path("seriesId").asString()).isEqualTo(series);
        assertThat(occurrence.path("seriesPosition").asInt()).isEqualTo(2);
        var other=tombstones.stream().filter(t->t.path("entityId").asString().equals(plain)).findFirst().orElseThrow();
        assertThat(other.has("seriesId")).isFalse();
        assertThat(other.has("seriesPosition")).isFalse();
        assertThat(error(push(client,client.op(Json.id(),T0,"{\"type\":\"task.uncomplete\",\"taskId\":\""+first+"\"}")))).isEqualTo("successor_in_use");
    }

    // Spec invariant (REQ-TAR-005b, Q102): leaving done by task.patch goes through the undo rule like task.uncomplete,
    // so a series never has two open occurrences; done -> canceled keeps the successor (Q237: it already is the next one).
    @Test void leavingDoneByPatchFollowsTheSuccessorRule() throws Exception {
        var client=account("series-patch-done");String first=Json.id(),series=Json.id(),next=Json.id(),third=Json.id();
        push(client,client.op(Json.id(),T0.minusSeconds(60),occurrence(first,series,"FREQ=DAILY","2026-11-16","2026-11-16",T0.minusSeconds(60))));
        push(client,client.op(Json.id(),T0,complete(first,T0,"2026-11-16",next)));
        var doing=push(client,client.op(Json.id(),T0,patch(first,"\"status\":\"doing\"")));
        assertThat(status(doing)).isEqualTo("accepted");
        assertThat(task(doing,next).path("withdrawnAt").isString()).isTrue();
        assertThat(open(client.user(),series)).isEqualTo(1);
        // The redo restores the withdrawn successor; once it is used, leaving done is refused.
        push(client,client.op(Json.id(),T0,complete(first,T0,"2026-11-16",next)));
        assertThat(open(client.user(),series)).isEqualTo(1);
        push(client,client.op(Json.id(),T0,complete(next,T0,"2026-11-16",third)));
        assertThat(error(push(client,client.op(Json.id(),T0,patch(first,"\"status\":\"todo\""))))).isEqualTo("successor_in_use");
        assertThat(count("select count(*) from tasks where user_id='"+client.user()+"' and id='"+first+"' and status='done'")).isEqualTo(1);
        // done -> canceled closes the occurrence again: the successor stays, still one open occurrence.
        var canceled=push(client,client.op(Json.id(),T0,patch(first,"\"status\":\"canceled\"")));
        assertThat(status(canceled)).isEqualTo("accepted");
        assertThat(open(client.user(),series)).isEqualTo(1);
    }

    // Q241 (20/11/2026, issue 11 criterion 1): completing a canceled occurrence whose successor already exists marks it
    // done with normal XP and generates no new successor, even when "today" is past the successor's date.
    @Test void completingACanceledOccurrenceKeepsItsSuccessorAndGeneratesNoOther() throws Exception {
        var client=account("series-q241");String first=Json.id(),series=Json.id(),next=Json.id(),other=Json.id();
        push(client,client.op(Json.id(),T0.minusSeconds(60),occurrence(first,series,"FREQ=WEEKLY","2026-11-16","2026-11-16",T0.minusSeconds(60))));
        push(client,client.op(Json.id(),T0,cancel(first,next)));
        Instant later=Instant.parse("2026-11-30T15:00:00Z");
        CLOCK.now=later;
        var done=push(client,client.op(Json.id(),later,complete(first,later,"2026-11-30",other)));
        assertThat(status(done)).isEqualTo("accepted");
        assertThat(task(done,first).path("status").asString()).isEqualTo("done");
        assertThat(count("select count(*) from tasks where user_id='"+client.user()+"' and id='"+other+"'")).isZero();
        assertThat(open(client.user(),series)).isEqualTo(1);
        assertThat(count("select count(*) from xp_events where user_id='"+client.user()+"' and active")).isEqualTo(1);
    }

    // Q242 (20/11/2026, issue 11 criterion 2): "esta e as próximas" is an edit of the successor (REQ-TAR-005b), so once
    // the series of the previous occurrence was ended by series.split after its completion, undoing that completion is
    // refused with successor_in_use and nothing changes. "Não repete" (series.end alone) keeps the plain undo.
    @Test void undoAfterASplitFindsTheMovedSuccessor() throws Exception {
        var client=account("series-split-undo");String first=Json.id(),series=Json.id(),second=Json.id(),fresh=Json.id();
        push(client,client.op(Json.id(),T0.minusSeconds(60),occurrence(first,series,"FREQ=DAILY","2026-11-16","2026-11-16",T0.minusSeconds(60))));
        push(client,client.op(Json.id(),T0,complete(first,T0,"2026-11-16",second)));
        push(client,client.op(Json.id(),T0,patch(second,"\"title\":\"Regar e adubar\"")),client.op(Json.id(),T0,split(second,fresh,"FREQ=WEEKLY","2026-11-17")));
        assertThat(error(push(client,client.op(Json.id(),T0,"{\"type\":\"task.uncomplete\",\"taskId\":\""+first+"\"}")))).isEqualTo("successor_in_use");
        assertThat(error(push(client,client.op(Json.id(),T0,patch(first,"\"status\":\"todo\""))))).isEqualTo("successor_in_use");
        assertThat(count("select count(*) from tasks where user_id='"+client.user()+"' and id='"+first+"' and status='done'")).isEqualTo(1);
        assertThat(count("select count(*) from xp_events where user_id='"+client.user()+"' and active")).isEqualTo(1);
        assertThat(count("select count(*) from task_series where user_id='"+client.user()+"' and id='"+series+"' and end_reason='split'")).isEqualTo(1);
        // "Não repete" on the open occurrence, then completing it: no split, so the undo is the plain one.
        String alone=Json.id(),aloneSeries=Json.id();
        CLOCK.now=T0.plusSeconds(60);
        push(client,client.op(Json.id(),CLOCK.now,occurrence(alone,aloneSeries,"FREQ=DAILY","2026-11-16","2026-11-16",T0)));
        CLOCK.now=T0.plusSeconds(120);
        push(client,client.op(Json.id(),CLOCK.now,end(aloneSeries)));
        CLOCK.now=T0.plusSeconds(180);
        push(client,client.op(Json.id(),CLOCK.now,complete(alone,CLOCK.now,"2026-11-16",Json.id())));
        assertThat(status(push(client,client.op(Json.id(),CLOCK.now,"{\"type\":\"task.uncomplete\",\"taskId\":\""+alone+"\"}")))).isEqualTo("accepted");
    }

    // Q243 (20/11/2026): the split is recorded as task_series.end_reason, never inferred from instants. series.end and
    // the creation of another series at the very same instant is not a split: the undo stays the plain one.
    @Test void anEndAndANewSeriesAtTheSameInstantAreNotASplit() throws Exception {
        var client=account("series-q243");String alone=Json.id(),aloneSeries=Json.id(),other=Json.id(),otherSeries=Json.id();
        push(client,client.op(Json.id(),T0,occurrence(alone,aloneSeries,"FREQ=DAILY","2026-11-16","2026-11-16",T0)));
        push(client,client.op(Json.id(),T0,end(aloneSeries)),client.op(Json.id(),T0,occurrence(other,otherSeries,"FREQ=WEEKLY","2026-11-16","2026-11-16",T0)));
        push(client,client.op(Json.id(),T0,complete(alone,T0,"2026-11-16",Json.id())));
        assertThat(status(push(client,client.op(Json.id(),T0,"{\"type\":\"task.uncomplete\",\"taskId\":\""+alone+"\"}")))).isEqualTo("accepted");
        assertThat(count("select count(*) from tasks where user_id='"+client.user()+"' and id='"+alone+"' and status='todo'")).isEqualTo(1);
        assertThat(count("select count(*) from task_series where user_id='"+client.user()+"' and id='"+aloneSeries+"' and end_reason='ended'")).isEqualTo(1);
    }

    // A tag deleted in the account leaves the template, so successors never carry it (spec/06 §8.3).
    @Test void deletingATagRemovesItFromTheTemplate() throws Exception {
        var client=account("series-tag");String tag=Json.id(),first=Json.id(),series=Json.id(),next=Json.id();
        push(client,client.op(Json.id(),T0.minusSeconds(60),"{\"type\":\"tag.create\",\"tagId\":\""+tag+"\",\"name\":\"Casa\",\"colorToken\":null}"),
            client.op(Json.id(),T0.minusSeconds(60),occurrence(first,series,"FREQ=DAILY","2026-11-16","2026-11-16",T0.minusSeconds(60)).replace("\"tagIds\":[]","\"tagIds\":[\""+tag+"\"]")));
        var deleted=push(client,client.op(Json.id(),T0,"{\"type\":\"tag.delete\",\"tagId\":\""+tag+"\"}"));
        assertThat(kind(deleted,"taskSeries").getFirst().path("templateTagIds").size()).isZero();
        var done=push(client,client.op(Json.id(),T0,complete(first,T0,"2026-11-16",next)));
        assertThat(task(done,next).path("tagIds").size()).isZero();
    }

    // CLAUDE §5 layer 3: B neither skips, splits, ends nor reads A's series.
    @Test void anotherAccountCannotTouchOrReadTheSeries() throws Exception {
        var a=account("series-leak-a");var b=account("series-leak-b");String first=Json.id(),series=Json.id();
        push(a,a.op(Json.id(),T0.minusSeconds(60),occurrence(first,series,"FREQ=DAILY","2026-11-16","2026-11-16",T0.minusSeconds(60))));
        assertThat(error(push(b,b.op(Json.id(),T0,skip(first,Json.id()))))).isEqualTo("resource_inaccessible");
        assertThat(error(push(b,b.op(Json.id(),T0,split(first,Json.id(),"FREQ=DAILY","2026-11-16"))))).isEqualTo("resource_inaccessible");
        assertThat(error(push(b,b.op(Json.id(),T0,end(series))))).isEqualTo("resource_inaccessible");
        assertThat(error(push(b,b.op(Json.id(),T0,complete(first,T0,"2026-11-16",Json.id()))))).isEqualTo("resource_inaccessible");
        assertThat(snapshot(b,"taskSeries")).isEmpty();
        assertThat(snapshot(b,"task")).isEmpty();
        assertThat(snapshot(a,"taskSeries")).hasSize(1);
        assertThat(count("select count(*) from task_series where user_id='"+a.user()+"' and ended_at is null")).isEqualTo(1);
        assertThat(open(a.user(),series)).isEqualTo(1);
        // Issue 12: B's undo of A's done occurrence is refused like the other commands; A's successor is not withdrawn.
        String next=Json.id();
        push(a,a.op(Json.id(),T0,complete(first,T0,"2026-11-16",next)));
        assertThat(error(push(b,b.op(Json.id(),T0,"{\"type\":\"task.uncomplete\",\"taskId\":\""+first+"\"}")))).isEqualTo("resource_inaccessible");
        assertThat(count("select count(*) from tasks where user_id='"+a.user()+"' and id='"+first+"' and status='done'")).isEqualTo(1);
        assertThat(count("select count(*) from tasks where user_id='"+a.user()+"' and id='"+next+"' and withdrawn_at is null")).isEqualTo(1);
        assertThat(count("select count(*) from xp_events where user_id='"+a.user()+"' and source_id='"+first+"' and active")).isEqualTo(1);
    }
}
