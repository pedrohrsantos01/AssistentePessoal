package dev.ritmo;

import dev.ritmo.shared.Json;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.testcontainers.postgresql.PostgreSQLContainer;
import tools.jackson.databind.JsonNode;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** Issue 01 of slice 6: tasks foundation (V7, additive contract, empty tasks module) with proven account isolation. */
@SpringBootTest(webEnvironment=SpringBootTest.WebEnvironment.RANDOM_PORT)
class TasksIsolationTests {
    static final PostgreSQLContainer POSTGRES=new PostgreSQLContainer("postgres@sha256:5a5a84b19854a9ffaa54082c166ff4ec27473a361e496e5ea167f298f2da9722");
    static final List<String> TABLES=List.of("tasks","task_series","tags","task_tags");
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
    @LocalServerPort int port;

    private HttpResponse<String> send(String method,String path,String token,String body,String version) throws Exception {
        var request=HttpRequest.newBuilder(URI.create("http://127.0.0.1:"+port+"/api/v1/"+path))
            .header("Content-Type","application/json").header("X-Ritmo-Protocol","m1.1").header("X-App-Version",version)
            .header("Idempotency-Key",Json.id());
        if(token!=null) request.header("Authorization","Bearer "+token);
        request.method(method,body==null?HttpRequest.BodyPublishers.noBody():HttpRequest.BodyPublishers.ofString(body));
        return HttpClient.newHttpClient().send(request.build(),HttpResponse.BodyHandlers.ofString());
    }
    private JsonNode post(String path,String token,String body,int expected) throws Exception {
        var response=send("POST",path,token,body,"0.1.0");
        assertThat(response.statusCode()).as(response.body()).isEqualTo(expected);
        return Json.read(response.body());
    }
    private JsonNode account(String prefix) throws Exception {
        return post("auth/register",null,"{\"email\":\""+prefix+Json.id()+"@example.test\",\"password\":\"fixture-password\",\"displayName\":\"Pessoa\",\"deviceId\":\"01996300-0000-7000-8000-000000000002\"}",201);
    }
    private Connection owner() throws SQLException {return DriverManager.getConnection(POSTGRES.getJdbcUrl(),POSTGRES.getUsername(),POSTGRES.getPassword());}
    private Connection domain() throws SQLException {return DriverManager.getConnection(POSTGRES.getJdbcUrl(),"ritmo_domain","test-domain");}

    /** Inserts one row in each new table for the account, bypassing RLS as the migration owner. */
    private void seed(String user,String task,String series,String tag) throws SQLException {
        try(var connection=owner();var statement=connection.createStatement()) {
            statement.execute("insert into task_series(user_id,id,rrule,anchor_date,created_at,updated_at,revision) values('"+user+"','"+series+"','FREQ=DAILY','2026-09-25',now(),now(),1)");
            statement.execute("insert into tasks(user_id,id,title,status,priority,series_id,series_position,sort_order,created_at,updated_at,revision) values('"+user+"','"+task+"','Pagar conta','todo','none','"+series+"',1,0,now(),now(),1)");
            statement.execute("insert into tags(user_id,id,name,name_key,created_at,updated_at,revision) values('"+user+"','"+tag+"','Casa','casa',now(),now(),1)");
            statement.execute("insert into task_tags(user_id,task_id,tag_id) values('"+user+"','"+task+"','"+tag+"')");
        }
    }
    private static void sqlState(org.assertj.core.api.ThrowableAssert.ThrowingCallable call,String state) {
        assertThatThrownBy(call).isInstanceOf(SQLException.class).satisfies(e->assertThat(((SQLException)e).getSQLState()).isEqualTo(state));
    }

    @Test void anotherAccountCannotReadChangeOrInsertTaskDataAndRuntimeOwnsNoTable() throws Exception {
        String userA=account("tasks-a").path("accountId").asString(),userB=account("tasks-b").path("accountId").asString();
        String task=Json.id(),series=Json.id(),tag=Json.id();
        seed(userA,task,series,tag);
        try(var connection=domain();var statement=connection.createStatement()) {
            try(var rows=statement.executeQuery("""
                select count(*) filter (where pg_get_userbyid(relowner)=current_user),count(*) filter (where relrowsecurity and relforcerowsecurity),count(*)
                from pg_class where relname in ('tasks','task_series','tags','task_tags') and relkind='r'
                """)) {
                rows.next();assertThat(rows.getInt(1)).isZero();assertThat(rows.getInt(2)).isEqualTo(4);assertThat(rows.getInt(3)).isEqualTo(4);
            }
            connection.setAutoCommit(false);
            try(var setting=connection.prepareStatement("select set_config('app.user_id',?,true)")) {setting.setString(1,userB);setting.execute();}
            for(String table:TABLES) try(var rows=statement.executeQuery("select count(*) from "+table)) {rows.next();assertThat(rows.getInt(1)).as(table).isZero();}
            assertThat(statement.executeUpdate("update tasks set title='Invadido' where user_id='"+userA+"'")).isZero();
            assertThat(statement.executeUpdate("update task_series set rrule='FREQ=WEEKLY' where user_id='"+userA+"'")).isZero();
            assertThat(statement.executeUpdate("update tags set name='Invadido' where user_id='"+userA+"'")).isZero();
            assertThat(statement.executeUpdate("delete from task_tags where user_id='"+userA+"'")).isZero();
            connection.rollback();
            try(var setting=connection.prepareStatement("select set_config('app.user_id',?,true)")) {setting.setString(1,userB);setting.execute();}
            sqlState(()->statement.execute("insert into tags(user_id,id,name,name_key,created_at,updated_at,revision) values('"+userA+"','"+Json.id()+"','X','x',now(),now(),1)"),"42501");
            connection.rollback();
            // B cannot attach its own row to A's tag or task: the composite foreign keys include the account.
            try(var setting=connection.prepareStatement("select set_config('app.user_id',?,true)")) {setting.setString(1,userB);setting.execute();}
            String own=Json.id();
            statement.execute("insert into tasks(user_id,id,title,status,priority,sort_order,created_at,updated_at,revision) values('"+userB+"','"+own+"','Minha','todo','none',0,now(),now(),1)");
            sqlState(()->statement.execute("insert into task_tags(user_id,task_id,tag_id) values('"+userB+"','"+own+"','"+tag+"')"),"23503");
            connection.rollback();
        }
        try(var connection=owner();var statement=connection.createStatement()) {
            for(String table:TABLES) try(var rows=statement.executeQuery("select count(*) from "+table+" where user_id='"+userA+"'")) {rows.next();assertThat(rows.getInt(1)).as(table).isEqualTo(1);}
            try(var rows=statement.executeQuery("select title from tasks where id='"+task+"'")) {rows.next();assertThat(rows.getString(1)).isEqualTo("Pagar conta");}
        }
    }

    @Test void taskConstraintsRejectInvalidDeadlinesSubtasksAndLimits() throws Exception {
        String user=account("tasks-check").path("accountId").asString(),parent=Json.id(),series=Json.id();
        seed(user,parent,series,Json.id());
        String insert="insert into tasks(user_id,id,title,status,priority,sort_order,created_at,updated_at,revision,due_date,due_at,parent_id,series_id,series_position) values('"+user+"',";
        try(var connection=owner();var statement=connection.createStatement()) {
            // Q94: at most one of due_date and due_at.
            sqlState(()->statement.execute(insert+"'"+Json.id()+"','A','todo','none',0,now(),now(),1,'2026-09-25','2026-09-25T13:00:00Z',null,null,null)"),"23514");
            // Q108: a subtask has no deadline nor series.
            sqlState(()->statement.execute(insert+"'"+Json.id()+"','A','todo','none',0,now(),now(),1,'2026-09-25',null,'"+parent+"',null,null)"),"23514");
            sqlState(()->statement.execute(insert+"'"+Json.id()+"','A','todo','none',0,now(),now(),1,null,null,'"+parent+"','"+series+"',2)"),"23514");
            // One level only: a subtask of a subtask fails.
            String child=Json.id();
            statement.execute(insert+"'"+child+"','Filha','todo','none',0,now(),now(),1,null,null,'"+parent+"',null,null)");
            sqlState(()->statement.execute(insert+"'"+Json.id()+"','Neta','todo','none',0,now(),now(),1,null,null,'"+child+"',null,null)"),"23514");
            // Q177 status and Q101 positions consumed once, even if the occurrence is deleted.
            sqlState(()->statement.execute(insert+"'"+Json.id()+"','A','paused','none',0,now(),now(),1,null,null,null,null,null)"),"23514");
            statement.execute(insert+"'"+Json.id()+"','Pulada','skipped','none',0,now(),now(),1,null,null,null,'"+series+"',2)");
            statement.execute("update tasks set deleted_at=now() where user_id='"+user+"' and series_position=2");
            sqlState(()->statement.execute(insert+"'"+Json.id()+"','Repetida','todo','none',0,now(),now(),1,null,null,null,'"+series+"',2)"),"23505");
            // Q201 and edge case 7: title <= 500, notes <= 5000 code points, tag names 1..40.
            sqlState(()->statement.execute(insert+"'"+Json.id()+"','"+"a".repeat(501)+"','todo','none',0,now(),now(),1,null,null,null,null,null)"),"23514");
            statement.execute(insert+"'"+Json.id()+"','"+"😀".repeat(500)+"','todo','none',0,now(),now(),1,null,null,null,null,null)");
            sqlState(()->statement.execute("update tasks set notes=repeat('n',5001) where id='"+parent+"'"),"23514");
            statement.execute("update tasks set notes=repeat('n',5000) where id='"+parent+"'");
            sqlState(()->statement.execute("insert into tags(user_id,id,name,name_key,created_at,updated_at,revision) values('"+user+"','"+Json.id()+"','"+"t".repeat(41)+"','t',now(),now(),1)"),"23514");
            sqlState(()->statement.execute("insert into tags(user_id,id,name,name_key,created_at,updated_at,revision) values('"+user+"','"+Json.id()+"','CASA','casa',now(),now(),1)"),"23505");
            // Q201: at most 50 active subtasks per parent and 20 tags per task.
            for(int i=2;i<=50;i++) statement.execute(insert+"'"+Json.id()+"','Filha "+i+"','todo','none',0,now(),now(),1,null,null,'"+parent+"',null,null)");
            sqlState(()->statement.execute(insert+"'"+Json.id()+"','Filha 51','todo','none',0,now(),now(),1,null,null,'"+parent+"',null,null)"),"23514");
            for(int i=2;i<=20;i++) {
                String tag=Json.id();
                statement.execute("insert into tags(user_id,id,name,name_key,created_at,updated_at,revision) values('"+user+"','"+tag+"','Etiqueta "+i+"','etiqueta "+i+"',now(),now(),1)");
                statement.execute("insert into task_tags(user_id,task_id,tag_id) values('"+user+"','"+parent+"','"+tag+"')");
            }
            String extra=Json.id();
            statement.execute("insert into tags(user_id,id,name,name_key,created_at,updated_at,revision) values('"+user+"','"+extra+"','Extra','extra',now(),now(),1)");
            sqlState(()->statement.execute("insert into task_tags(user_id,task_id,tag_id) values('"+user+"','"+parent+"','"+extra+"')"),"23514");
            // Series: at most one of until_date and count.
            sqlState(()->statement.execute("insert into task_series(user_id,id,rrule,anchor_date,until_date,count,created_at,updated_at,revision) values('"+user+"','"+Json.id()+"','FREQ=DAILY','2026-09-25','2026-10-25',3,now(),now(),1)"),"23514");
            // Additive kinds and XP sources accepted by the widened checks; achievements stay out (slice 4).
            statement.execute("insert into sync_deleted_ids(user_id,entity_kind,entity_id,deleted_revision) values('"+user+"','task','"+Json.id()+"',1),('"+user+"','tag','"+Json.id()+"',1)");
            String grant=Json.id(),source=Json.id();
            statement.execute("insert into xp_events(user_id,id,source_type,source_id,amount,day_key,module,budget_cost,active,anchor_at,revision) values('"+user+"','"+grant+"','task_completion','"+source+"',8,'2026-09-25','tasks',16,true,'2026-09-25T13:00:00Z',1)");
            // V7.1 (Q196): a task grant carries its 24 h anchor; a habit grant never does.
            sqlState(()->statement.execute("insert into xp_events(user_id,id,source_type,source_id,amount,day_key,module,budget_cost,active,revision) values('"+user+"','"+Json.id()+"','task_completion','"+Json.id()+"',8,'2026-09-25','tasks',8,true,1)"),"23514");
            sqlState(()->statement.execute("insert into xp_events(user_id,id,source_type,source_id,amount,day_key,module,budget_cost,active,anchor_at,revision) values('"+user+"','"+Json.id()+"','habit_log','"+Json.id()+"',10,'2026-09-25','habits',10,true,'2026-09-25T13:00:00Z',1)"),"23514");
            statement.execute("insert into xp_award_decisions(user_id,source_type,source_id,outcome,xp_event_id,revision) values('"+user+"','task_completion','"+source+"','granted','"+grant+"',1)");
            statement.execute("insert into xp_daily_budgets(user_id,day_key,module,consumed,due_habit_count,revision) values('"+user+"','2026-09-25','tasks',16,0,1)");
            sqlState(()->statement.execute("insert into xp_events(user_id,id,source_type,source_id,amount,day_key,module,budget_cost,active,anchor_at,revision) values('"+user+"','"+Json.id()+"','task_completion','"+Json.id()+"',10,'2026-09-25','tasks',10,true,now(),1)"),"23514");
            sqlState(()->statement.execute("insert into xp_events(user_id,id,source_type,source_id,amount,day_key,module,budget_cost,active,anchor_at,revision) values('"+user+"','"+Json.id()+"','task_completion','"+Json.id()+"',5,'2026-09-25','tasks',15,true,now(),1)"),"23514");
            sqlState(()->statement.execute("insert into xp_events(user_id,id,source_type,source_id,amount,day_key,module,budget_cost,active,anchor_at,revision) values('"+user+"','"+Json.id()+"','task_completion','"+Json.id()+"',5,'2026-09-25','habits',5,true,now(),1)"),"23514");
            sqlState(()->statement.execute("insert into xp_daily_budgets(user_id,day_key,module,consumed,due_habit_count,revision) values('"+user+"','2026-09-25','achievements',0,0,1)"),"23514");
            sqlState(()->statement.execute("insert into sync_deleted_ids(user_id,entity_kind,entity_id,deleted_revision) values('"+user+"','taskSeries','"+Json.id()+"',1)"),"23514");
        }
    }

    @Test void taskAndTagCommandsOfLaterIssuesAreValidatedByTheContractAndRejectedUntilTheirSlice() throws Exception {
        var session=account("tasks-cmd");String token=session.path("accessToken").asString();
        String task=Json.id(),tag=Json.id();
        // Issue 03 accepts task.create/complete/uncomplete (TasksRuntimeTests); the rest waits for issue 04.
        var commands=List.of(
            "{\"type\":\"task.patch\",\"taskId\":\""+task+"\",\"patch\":{\"title\":\"Pagar\"}}",
            "{\"type\":\"task.delete\",\"taskId\":\""+task+"\"}",
            "{\"type\":\"tag.create\",\"tagId\":\""+tag+"\",\"name\":\"Casa\",\"colorToken\":null}",
            "{\"type\":\"tag.patch\",\"tagId\":\""+tag+"\",\"patch\":{\"name\":\"Lar\"}}",
            "{\"type\":\"tag.delete\",\"tagId\":\""+tag+"\"}");
        int sequence=1;
        for(String command:commands) {
            String body="{\"operations\":[{\"operationId\":\""+Json.id()+"\",\"deviceId\":\"01996300-0000-7000-8000-000000000002\",\"clientSequence\":"+(sequence++)
                +",\"occurredAt\":\"2026-09-25T13:00:00Z\",\"dependsOn\":[],\"command\":"+command+"}]}";
            var result=post("sync/push",token,body,200).at("/results/0/receipt");
            assertThat(result.path("status").asString()).as(command).isEqualTo("rejected");
            assertThat(result.at("/error/code").asString()).as(command).isEqualTo("validation_failed");
        }
        // Shape violations never reach the module: dueDate with dueAt, 501-code-point title, unknown field.
        String base="{\"type\":\"task.create\",\"taskId\":\""+Json.id()+"\",\"title\":\"%s\",\"notes\":null,\"priority\":\"none\",\"dueDate\":%s,\"dueAt\":%s,\"parentId\":null,\"tagIds\":[],\"reminderEnabled\":true,\"sortOrder\":0,\"createdAt\":\"2026-09-25T12:59:00Z\"%s}";
        for(String invalid:List.of(base.formatted("A","\"2026-09-25\"","\"2026-09-25T13:00:00Z\"",""),base.formatted("a".repeat(501),"null","null",""),base.formatted("A","null","null",",\"xp\":12"))) {
            String body="{\"operations\":[{\"operationId\":\""+Json.id()+"\",\"deviceId\":\"01996300-0000-7000-8000-000000000002\",\"clientSequence\":"+(sequence++)
                +",\"occurredAt\":\"2026-09-25T13:00:00Z\",\"dependsOn\":[],\"command\":"+invalid+"}]}";
            assertThat(post("sync/push",token,body,400).at("/error/code").asString()).isEqualTo("invalid_request");
        }
        try(var connection=owner();var statement=connection.createStatement();
            var rows=statement.executeQuery("select count(*) from tasks where user_id='"+session.path("accountId").asString()+"'")) {
            rows.next();assertThat(rows.getInt(1)).isZero();
        }
    }

    @Test void anOldBuildIsRequiredToUpdateBeforeReceivingTaskKinds() throws Exception {
        String token=account("tasks-version").path("accessToken").asString();
        try(var connection=owner();var statement=connection.createStatement()) {
            try {
                // Q206: the slice deploy raises the minimum; builds that do not know task/tag receive 426, not an invalid pull.
                statement.execute("update app_compatibility set min_supported_version='0.2.0' where singleton");
                var old=send("POST","sync/snapshots",token,"{}","0.1.0");
                assertThat(old.statusCode()).isEqualTo(426);assertThat(Json.read(old.body()).at("/error/code").asString()).isEqualTo("unsupported_version");
                assertThat(send("POST","sync/snapshots",token,"{}","0.2.0").statusCode()).isEqualTo(201);
            } finally {statement.execute("update app_compatibility set min_supported_version='0.1.0' where singleton");}
        }
    }
}
