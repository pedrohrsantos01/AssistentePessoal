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

/** Issue 04 of slice 6: edition (LWW per field), deletion with cascade and XP reversal, subtasks and tags end to end through HTTP. */
@SpringBootTest(webEnvironment=SpringBootTest.WebEnvironment.RANDOM_PORT)
class TasksEditingTests {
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


    static String patch(String task,String fields) {return "{\"type\":\"task.patch\",\"taskId\":\""+task+"\",\"patch\":{"+fields+"}}";}
    static String delete(String task) {return "{\"type\":\"task.delete\",\"taskId\":\""+task+"\"}";}
    static String subtask(String task,String parent,Instant createdAt) {
        return create(task,"high",createdAt).replace("\"parentId\":null","\"parentId\":\""+parent+"\"");
    }
    static String tag(String tag,String name) {return "{\"type\":\"tag.create\",\"tagId\":\""+tag+"\",\"name\":\""+name+"\",\"colorToken\":\"accent\"}";}
    static String tagged(String task,String tag,Instant createdAt) {
        return create(task,"none",createdAt).replace("\"tagIds\":[]","\"tagIds\":[\""+tag+"\"]");
    }
    private JsonNode task(String user,String task) throws SQLException {
        try(var connection=owner();var statement=connection.createStatement();var rows=statement.executeQuery(
            "select jsonb_build_object('title',title,'priority',priority,'dueDate',due_date,'status',status,'deleted',deleted_at is not null,"
            +"'completedAt',completed_at,'tags',(select count(*) from task_tags g where g.user_id=t.user_id and g.task_id=t.id))::text from tasks t where user_id='"+user+"' and id='"+task+"'")) {
            rows.next();return Json.read(rows.getString(1));
        }
    }

    @Test void editsOfDistinctFieldsConvergeAndTheSameFieldKeepsTheLastAccepted() throws Exception {
        var a=account("tasks-lww");var b=device(a);String task=Json.id();
        push(a,a.op(Json.id(),T0.minusSeconds(60),create(task,"none",T0.minusSeconds(60))));
        // Edge case 9: title on A and deadline on B both survive.
        String title=a.op(Json.id(),T0,patch(task,"\"title\":\" Pagar luz \",\"priority\":\"high\""));
        assertThat(status(push(a,title))).isEqualTo("accepted");
        var due=push(b,b.op(Json.id(),T0,patch(task,"\"dueDate\":\"2026-11-20\",\"dueAt\":null,\"priority\":\"low\"")));
        var projected=kind(due,"task").getFirst();
        assertThat(projected.path("title").asString()).isEqualTo("Pagar luz");
        assertThat(projected.path("dueDate").asString()).isEqualTo("2026-11-20");
        assertThat(projected.path("priority").asString()).isEqualTo("low");
        // A retry is not a new edition: the replay keeps the last accepted priority.
        assertThat(push(a,title).at("/results/0/replayed").asBoolean()).isTrue();
        assertThat(task(a.user(),task).path("priority").asString()).isEqualTo("low");
        // doing and canceled only by edition; done never by patch (contract) and doing keeps no completion.
        assertThat(status(push(a,a.op(Json.id(),T0,patch(task,"\"status\":\"doing\""))))).isEqualTo("accepted");
        assertThat(task(a.user(),task).path("status").asString()).isEqualTo("doing");
        assertThat(error(push(a,a.op(Json.id(),T0,patch(task,"\"title\":\"   \""))))).isEqualTo("validation_failed");
    }

    // Issue 05: manual order (REQ-TAR-003) and "reagendar todas para hoje" (Q199) are batches of task.patch from the
    // app; the server accepts them in one push and a second client converges on the same positions and deadlines.
    @Test void sortOrderAndBatchReschedulePatchesConvergeOnASecondClient() throws Exception {
        var a=account("tasks-order");var b=device(a);String first=Json.id(),second=Json.id(),third=Json.id();
        push(a,a.op(Json.id(),T0.minusSeconds(60),create(first,"none",T0.minusSeconds(60)).replace("\"dueDate\":null","\"dueDate\":\"2026-11-10\"")),
            a.op(Json.id(),T0.minusSeconds(60),create(second,"none",T0.minusSeconds(60)).replace("\"dueDate\":null","\"dueDate\":\"2026-11-11\"")),
            a.op(Json.id(),T0.minusSeconds(60),create(third,"none",T0.minusSeconds(60)).replace("\"dueAt\":null","\"dueAt\":\"2026-11-12T12:30:00Z\"")));
        var batch=push(a,a.op(Json.id(),T0,patch(third,"\"sortOrder\":0")),a.op(Json.id(),T0,patch(first,"\"sortOrder\":1")),a.op(Json.id(),T0,patch(second,"\"sortOrder\":2")),
            a.op(Json.id(),T0,patch(first,"\"dueDate\":\"2026-11-16\",\"dueAt\":null")),a.op(Json.id(),T0,patch(second,"\"dueDate\":\"2026-11-16\",\"dueAt\":null")),
            a.op(Json.id(),T0,patch(third,"\"dueDate\":null,\"dueAt\":\"2026-11-16T12:30:00Z\"")));
        assertThat(StreamSupport.stream(batch.path("results").spliterator(),false).map(r->r.at("/receipt/status").asString()).toList())
            .containsOnly("accepted").hasSize(6);
        var manifest=call("POST","sync/snapshots",b.token(),Json.id(),"{}",201);
        var page=call("GET","sync/snapshots/"+manifest.path("snapshotId").asString()+"?cursor="+manifest.path("firstPageCursor").asString(),b.token(),null,null,200);
        var tasks=StreamSupport.stream(page.path("entities").spliterator(),false).filter(e->e.path("kind").asString().equals("task")).map(e->e.path("value"))
            .collect(java.util.stream.Collectors.toMap(v->v.path("taskId").asString(),v->v));
        assertThat(tasks.get(third).path("sortOrder").asInt()).isZero();
        assertThat(tasks.get(first).path("sortOrder").asInt()).isEqualTo(1);
        assertThat(tasks.get(second).path("sortOrder").asInt()).isEqualTo(2);
        assertThat(tasks.get(first).path("dueDate").asString()).isEqualTo("2026-11-16");
        assertThat(tasks.get(third).path("dueAt").asString()).startsWith("2026-11-16T12:30:00");
        assertThat(tasks.get(third).path("dueDate").isNull()).isTrue();
        assertThat(tasks.values()).allMatch(v->!v.path("generatedUntouched").asBoolean());
    }

    @Test void subtasksHaveOneLevelNoDeadlineNoXpAndLeaveWithTheirParent() throws Exception {
        var client=account("tasks-sub");String parent=Json.id(),child=Json.id();
        push(client,client.op(Json.id(),T0.minusSeconds(60),create(parent,"none",T0.minusSeconds(60))));
        assertThat(status(push(client,client.op(Json.id(),T0.minusSeconds(60),subtask(child,parent,T0.minusSeconds(60)))))).isEqualTo("accepted");
        // REQ-TAR-007: no grandchild, no deadline, no XP.
        assertThat(error(push(client,client.op(Json.id(),T0,subtask(Json.id(),child,T0))))).isEqualTo("validation_failed");
        assertThat(error(push(client,client.op(Json.id(),T0,subtask(Json.id(),parent,T0).replace("\"dueDate\":null","\"dueDate\":\"2026-11-20\""))))).isEqualTo("validation_failed");
        assertThat(error(push(client,client.op(Json.id(),T0,patch(child,"\"dueDate\":\"2026-11-20\",\"dueAt\":null"))))).isEqualTo("validation_failed");
        var done=push(client,client.op(Json.id(),T0,complete(child,T0,"2026-11-16")));
        assertThat(kind(done,"task").getFirst().path("status").asString()).isEqualTo("done");
        assertThat(kind(done,"xpGrant")).isEmpty();
        assertThat(count("select count(*) from xp_events where user_id='"+client.user()+"'")).isZero();
        // Q201: at most 50 subtasks per parent.
        var ops=new ArrayList<String>();
        for(int index=0;index<49;index++) ops.add(client.op(Json.id(),T0,subtask(Json.id(),parent,T0)));
        push(client,ops.toArray(String[]::new));
        assertThat(error(push(client,client.op(Json.id(),T0,subtask(Json.id(),parent,T0))))).isEqualTo("validation_failed");
        // Q178: deleting the parent deletes the 50 subtasks in the same revision, each with its tombstone.
        var deleted=push(client,client.op(Json.id(),T0,delete(parent)));
        assertThat(status(deleted)).isEqualTo("accepted");
        assertThat(kind(deleted,"tombstone")).hasSize(51);
        assertThat(count("select count(*) from tasks where user_id='"+client.user()+"' and deleted_at is null")).isZero();
        assertThat(count("select count(distinct deleted_revision) from sync_deleted_ids where user_id='"+client.user()+"' and entity_kind='task'")).isEqualTo(1);
        assertThat(count("select count(*) from sync_deleted_ids where user_id='"+client.user()+"' and entity_kind='task'")).isEqualTo(51);
        // Spec/13 §18: a deleted resource is inaccessible and its id is never reused.
        assertThat(error(push(client,client.op(Json.id(),T0,patch(child,"\"title\":\"Outra\""))))).isEqualTo("resource_inaccessible");
        assertThat(error(push(client,client.op(Json.id(),T0,create(child,"none",T0))))).isEqualTo("id_content_conflict");
        assertThat(error(push(client,client.op(Json.id(),T0,subtask(Json.id(),parent,T0))))).isEqualTo("resource_inaccessible");
    }

    @Test void deletingOrCancelingADoneTaskRevertsXpOnlyWithin24Hours() throws Exception {
        var client=account("tasks-q95");String early=Json.id(),late=Json.id(),canceled=Json.id(),never=Json.id();
        push(client,client.op(Json.id(),T0.minusSeconds(60),create(early,"high",T0.minusSeconds(60))),client.op(Json.id(),T0.minusSeconds(60),create(late,"medium",T0.minusSeconds(60))),
            client.op(Json.id(),T0.minusSeconds(60),create(canceled,"low",T0.minusSeconds(60))),client.op(Json.id(),T0.minusSeconds(60),create(never,"low",T0.minusSeconds(60))));
        push(client,client.op(Json.id(),T0,complete(early,T0,"2026-11-16")),client.op(Json.id(),T0,complete(late,T0,"2026-11-16")),client.op(Json.id(),T0,complete(canceled,T0,"2026-11-16")));
        assertThat(count("select count(*) from xp_events where user_id='"+client.user()+"' and active")).isEqualTo(3);
        CLOCK.now=T0.plusSeconds(3600);
        var deleted=push(client,client.op(Json.id(),T0.plusSeconds(3600),delete(early)));
        assertThat(kind(deleted,"xpGrant").getFirst().path("active").asBoolean()).isFalse();
        var cancel=push(client,client.op(Json.id(),T0.plusSeconds(3600),patch(canceled,"\"status\":\"canceled\"")));
        assertThat(kind(cancel,"task").getFirst().path("status").asString()).isEqualTo("canceled");
        assertThat(kind(cancel,"task").getFirst().path("completedAt").isNull()).isTrue();
        assertThat(kind(cancel,"xpGrant").getFirst().path("active").asBoolean()).isFalse();
        // After 24 h the XP is preserved.
        CLOCK.now=T0.plusSeconds(25*3600);
        var kept=push(client,client.op(Json.id(),T0.plusSeconds(25*3600),delete(late)));
        assertThat(status(kept)).isEqualTo("accepted");
        assertThat(kind(kept,"xpGrant")).isEmpty();
        assertThat(count("select count(*) from xp_events where user_id='"+client.user()+"' and active")).isEqualTo(1);
        // canceled never grants.
        push(client,client.op(Json.id(),CLOCK.now,patch(never,"\"status\":\"canceled\"")));
        assertThat(count("select count(*) from xp_award_decisions where user_id='"+client.user()+"' and source_id='"+never+"'")).isZero();
    }

    @Test void deletionWinsOverAnEditInEitherOrder() throws Exception {
        var a=account("tasks-ec10");var b=device(a);String first=Json.id(),second=Json.id();
        push(a,a.op(Json.id(),T0.minusSeconds(60),create(first,"none",T0.minusSeconds(60))),a.op(Json.id(),T0.minusSeconds(60),create(second,"none",T0.minusSeconds(60))));
        // Edge case 10: deleted on A first, B's pending edit becomes a recoverable rejection.
        push(a,a.op(Json.id(),T0,delete(first)));
        assertThat(error(push(b,b.op(Json.id(),T0,patch(first,"\"title\":\"Editada\""))))).isEqualTo("resource_inaccessible");
        assertThat(error(push(b,b.op(Json.id(),T0,complete(first,T0,"2026-11-16"))))).isEqualTo("resource_inaccessible");
        // Edited on B first, then deleted on A: still deleted.
        assertThat(status(push(b,b.op(Json.id(),T0,patch(second,"\"title\":\"Editada\""))))).isEqualTo("accepted");
        assertThat(status(push(a,a.op(Json.id(),T0,delete(second))))).isEqualTo("accepted");
        assertThat(task(a.user(),first).path("deleted").asBoolean()).isTrue();
        assertThat(task(a.user(),second).path("deleted").asBoolean()).isTrue();
    }

    @Test void deletingATagRemovesItFromEverySetAndNeverDeletesTasks() throws Exception {
        var a=account("tasks-tags");var b=device(a);String home=Json.id(),task=Json.id(),other=Json.id();
        assertThat(status(push(a,a.op(Json.id(),T0,tag(home,"Casa"))))).isEqualTo("accepted");
        // Q201: unique among active tags by title_key.
        assertThat(error(push(a,a.op(Json.id(),T0,tag(Json.id(),"  CASA "))))).isEqualTo("title_unavailable");
        var renamed=push(a,a.op(Json.id(),T0,"{\"type\":\"tag.patch\",\"tagId\":\""+home+"\",\"patch\":{\"name\":\"Lar\",\"colorToken\":\"green\"}}"));
        assertThat(kind(renamed,"tag").getFirst().path("name").asString()).isEqualTo("Lar");
        assertThat(kind(renamed,"tag").getFirst().path("colorToken").asString()).isEqualTo("green");
        push(a,a.op(Json.id(),T0,tagged(task,home,T0)),a.op(Json.id(),T0,create(other,"none",T0)));
        assertThat(task(a.user(),task).path("tags").asInt()).isEqualTo(1);
        var removed=push(a,a.op(Json.id(),T0,"{\"type\":\"tag.delete\",\"tagId\":\""+home+"\"}"));
        assertThat(kind(removed,"tombstone").getFirst().path("entityKind").asString()).isEqualTo("tag");
        assertThat(kind(removed,"task").getFirst().path("tagIds").size()).isZero();
        assertThat(task(a.user(),task).path("deleted").asBoolean()).isFalse();
        // Spec/06 §8.3: a concurrent patch that still names the deleted tag is applied without it.
        var late=push(b,b.op(Json.id(),T0,patch(other,"\"tagIds\":[\""+home+"\"],\"title\":\"Com etiqueta\"")));
        assertThat(status(late)).isEqualTo("accepted");
        assertThat(kind(late,"task").getFirst().path("tagIds").size()).isZero();
        assertThat(kind(late,"task").getFirst().path("title").asString()).isEqualTo("Com etiqueta");
        assertThat(error(push(a,a.op(Json.id(),T0,tag(home,"Outra"))))).isEqualTo("id_content_conflict");
        assertThat(error(push(a,a.op(Json.id(),T0,"{\"type\":\"tag.patch\",\"tagId\":\""+home+"\",\"patch\":{\"name\":\"X\"}}")))).isEqualTo("resource_inaccessible");
        // The name is free again once the tag is deleted.
        assertThat(status(push(a,a.op(Json.id(),T0,tag(Json.id(),"Lar"))))).isEqualTo("accepted");
    }

    @Test void anotherAccountCannotEditDeleteNestOrTagWithForeignEntities() throws Exception {
        var a=account("tasks-edit-owner");var b=account("tasks-edit-intruder");String task=Json.id(),label=Json.id(),own=Json.id();
        push(a,a.op(Json.id(),T0,create(task,"none",T0)),a.op(Json.id(),T0,tag(label,"Casa")));
        push(b,b.op(Json.id(),T0,create(own,"none",T0)));
        assertThat(error(push(b,b.op(Json.id(),T0,patch(task,"\"title\":\"Invadida\""))))).isEqualTo("resource_inaccessible");
        assertThat(error(push(b,b.op(Json.id(),T0,delete(task))))).isEqualTo("resource_inaccessible");
        assertThat(error(push(b,b.op(Json.id(),T0,subtask(Json.id(),task,T0))))).isEqualTo("resource_inaccessible");
        assertThat(error(push(b,b.op(Json.id(),T0,tagged(Json.id(),label,T0))))).isEqualTo("resource_inaccessible");
        assertThat(error(push(b,b.op(Json.id(),T0,patch(own,"\"tagIds\":[\""+label+"\"]"))))).isEqualTo("resource_inaccessible");
        assertThat(error(push(b,b.op(Json.id(),T0,"{\"type\":\"tag.patch\",\"tagId\":\""+label+"\",\"patch\":{\"name\":\"Minha\"}}")))).isEqualTo("resource_inaccessible");
        assertThat(error(push(b,b.op(Json.id(),T0,"{\"type\":\"tag.delete\",\"tagId\":\""+label+"\"}")))).isEqualTo("resource_inaccessible");
        assertThat(task(a.user(),task).path("title").asString()).isEqualTo("Pagar conta");
        assertThat(count("select count(*) from tags where user_id='"+a.user()+"' and deleted_at is null and name='Casa'")).isEqualTo(1);
        var manifest=call("POST","sync/snapshots",b.token(),Json.id(),"{}",201);
        var page=call("GET","sync/snapshots/"+manifest.path("snapshotId").asString()+"?cursor="+manifest.path("firstPageCursor").asString(),b.token(),null,null,200);
        assertThat(page.toString()).doesNotContain(task).doesNotContain(label);
        // Composite foreign key: a task of B can never point to a tag of A, even bypassing the module.
        try(var connection=owner();var statement=connection.createStatement()) {
            statement.execute("insert into task_tags(user_id,task_id,tag_id) values('"+b.user()+"','"+own+"','"+label+"')");
            throw new AssertionError("foreign tag accepted");
        } catch(SQLException expected) {assertThat(expected.getSQLState()).isEqualTo("23503");}
        // RLS: B's setting sees no tag of A.
        try(var domain=DriverManager.getConnection(POSTGRES.getJdbcUrl(),"ritmo_domain","test-domain")) {
            domain.setAutoCommit(false);
            try(var setting=domain.prepareStatement("select set_config('app.user_id',?,true)")) {setting.setString(1,b.user());setting.execute();}
            try(var statement=domain.createStatement();var rows=statement.executeQuery("select count(*) from tags where id='"+label+"'")) {rows.next();assertThat(rows.getInt(1)).isZero();}
            domain.rollback();
        }
    }
}
