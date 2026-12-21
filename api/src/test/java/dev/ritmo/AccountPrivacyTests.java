package dev.ritmo;

import dev.ritmo.shared.Json;
import dev.ritmo.sync.AccountPurge;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Base64;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.testcontainers.postgresql.PostgreSQLContainer;
import tools.jackson.databind.JsonNode;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;

/**
 * REQ-CTA-011 and REQ-CTA-012 (Q169, Q168, Q349-Q353): deletion with immediate effects, the answer other devices get,
 * the Google grant, the daily purge (every table with user_id, the tombstone, batches and expired sessions) and the
 * ritmo-export-v1 export, with isolation between accounts.
 */
@SpringBootTest(webEnvironment=SpringBootTest.WebEnvironment.RANDOM_PORT,properties="ritmo.sync.max-live-snapshots=100")
class AccountPrivacyTests {
    static final PostgreSQLContainer POSTGRES=new PostgreSQLContainer("postgres@sha256:5a5a84b19854a9ffaa54082c166ff4ec27473a361e496e5ea167f298f2da9722");
    static final SimulatedGoogle GOOGLE=new SimulatedGoogle();
    static final String READONLY="https://www.googleapis.com/auth/calendar.readonly";
    static final String PASSWORD="fixture-password";
    static {
        POSTGRES.start();
        try(var connection=DriverManager.getConnection(POSTGRES.getJdbcUrl(),POSTGRES.getUsername(),POSTGRES.getPassword());var statement=connection.createStatement()) {
            statement.execute("CREATE ROLE ritmo_domain LOGIN PASSWORD 'test-domain'; CREATE ROLE ritmo_identity LOGIN PASSWORD 'test-identity';");
        } catch(SQLException e) {throw new ExceptionInInitializerError(e);}
    }
    @DynamicPropertySource static void properties(DynamicPropertyRegistry properties) {
        properties.add("server.address",()->"127.0.0.1");
        properties.add("ritmo.sync-retention.enabled",()->false);
        properties.add("ritmo.agenda.polling-enabled",()->false);
        // The tests drive the purge themselves, in batches of two accounts.
        properties.add("ritmo.account-purge.enabled",()->false);
        properties.add("ritmo.account-purge.accounts",()->2);
        // The deletion and export quotas keep their production values (5 and 3 per 15 minutes, per account).
        for(String scope:List.of("api-ip","account","login","register","reset-request","reset-confirm","refresh","revoke","google-notifications"))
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
        properties.add("ritmo.signing-key",()->Base64.getEncoder().encodeToString(new byte[32]));
        properties.add("ritmo.google.client-id",()->"fixture-client");
        properties.add("ritmo.google.client-secret",()->"fixture-client-secret");
        properties.add("ritmo.google.redirect-uri",()->"https://api.example.test/api/v1/agenda/google/callback");
        properties.add("ritmo.google.authorization-url",()->GOOGLE.origin()+"/o/oauth2/v2/auth");
        properties.add("ritmo.google.token-url",()->GOOGLE.origin()+"/token");
        properties.add("ritmo.google.revocation-url",()->GOOGLE.origin()+"/revoke");
        properties.add("ritmo.google.calendar-url",()->GOOGLE.origin()+"/calendar/v3");
        byte[] key=new byte[32];java.util.Arrays.fill(key,(byte)5);
        properties.add("ritmo.calendar.token-key",()->"k1:"+Base64.getEncoder().encodeToString(key));
    }
    @LocalServerPort int port;
    @Autowired AccountPurge purge;
    @Autowired dev.ritmo.agenda.Agenda agenda;

    // ---- HTTP ----
    private HttpResponse<String> send(String method,String path,String token,String body,Map<String,String> extra) throws Exception {
        var request=HttpRequest.newBuilder(URI.create("http://127.0.0.1:"+port+"/api/v1/"+path)).timeout(Duration.ofSeconds(30))
            .header("Content-Type","application/json").header("X-Ritmo-Protocol","m1.1").header("X-App-Version","0.1.0");
        if(token!=null) request.header("Authorization","Bearer "+token);
        extra.forEach(request::header);
        request.method(method,body==null?HttpRequest.BodyPublishers.noBody():HttpRequest.BodyPublishers.ofString(body));
        return HttpClient.newHttpClient().send(request.build(),HttpResponse.BodyHandlers.ofString());
    }
    private JsonNode call(String method,String path,String token,String body,int expected) throws Exception {
        var response=send(method,path,token,body,Map.of());
        assertThat(response.statusCode()).as(method+" "+path+": "+response.body()).isEqualTo(expected);
        return response.body().isEmpty()?Json.object():Json.read(response.body());
    }
    private static String error(JsonNode body) {return body.at("/error/code").asString();}

    // ---- Accounts ----
    record Account(String id,String email,String name,JsonNode session) {
        String token() {return session.path("accessToken").asString();}
    }
    private static String random() {return Json.id().substring(24);}
    private Account register(String prefix) throws Exception {
        String email=prefix+"-"+random()+"@example.test",name="Pessoa "+random();
        var session=call("POST","auth/register",null,Json.object().put("email",email).put("password",PASSWORD).put("displayName",name)
            .put("deviceId",Json.id()).toString(),201);
        return new Account(session.path("accountId").asString(),email,name,session);
    }
    private JsonNode login(String email,int expected) throws Exception {
        return call("POST","auth/login",null,Json.object().put("email",email).put("password",PASSWORD).put("deviceId",Json.id()).toString(),expected);
    }
    private HttpResponse<String> delete(String token,String password,String confirmation) throws Exception {
        return send("POST","account/delete",token,Json.object().put("password",password).put("confirmation",confirmation).toString(),Map.of());
    }
    private void deleted(Account account) throws Exception {
        var response=delete(account.token(),PASSWORD,"EXCLUIR");
        assertThat(response.statusCode()).as(response.body()).isEqualTo(204);
    }
    private HttpResponse<String> refresh(JsonNode session) throws Exception {
        return send("POST","auth/refresh",null,Json.object().put("refreshToken",session.path("refreshToken").asString()).toString(),Map.of());
    }

    // ---- Domain data, through the real sync push ----
    private final AtomicInteger sequence=new AtomicInteger();
    private final String device=Json.id();
    private JsonNode operation(JsonNode command) {
        var operation=Json.object().put("operationId",Json.id()).put("deviceId",device).put("clientSequence",sequence.incrementAndGet())
            .put("occurredAt",Instant.now().truncatedTo(ChronoUnit.MILLIS).toString());
        operation.set("dependsOn",Json.array());operation.set("command",command);return operation;
    }
    private void push(String token,List<JsonNode> commands) throws Exception {
        var operations=Json.array();commands.forEach(command->operations.add(operation(command)));
        var body=Json.object();body.set("operations",operations);
        var response=send("POST","sync/push",token,body.toString(),Map.of("Idempotency-Key",Json.id()));
        assertThat(response.statusCode()).as(response.body()).isEqualTo(200);
        for(var result:Json.read(response.body()).path("results")) assertThat(result.at("/receipt/status").asString()).as(result.toString()).isEqualTo("accepted");
    }
    private static JsonNode context() {return Json.object().put("timezone","UTC").put("dayStartHour",4);}
    private static String today() {return LocalDate.ofInstant(Instant.now().minus(Duration.ofHours(4)),ZoneOffset.UTC).toString();}
    /** What a seed created: the ids and texts that must leave with the account and never cross to another. */
    record Seed(String habit,String quantity,String removedHabit,String task,String series,String tag,String label) {}
    private Seed seed(Account account,String label) throws Exception {
        String habit=Json.id(),quantity=Json.id(),removed=Json.id(),task=Json.id(),series=Json.id(),seriesId=Json.id(),tag=Json.id();
        String today=today(),now=Instant.now().minusSeconds(1).truncatedTo(ChronoUnit.MILLIS).toString();
        var commands=new ArrayList<JsonNode>();
        commands.add(habitCreate(habit,"Caminhar "+label,"binary",today));
        var drink=habitCreate(quantity,"Beber "+label,"quantitative",today);drink.put("targetAmount","2.000").put("unit","L");commands.add(drink);
        commands.add(habitCreate(removed,"Ler "+label,"binary",today));
        var mark=Json.object().put("type","habit.mark").put("habitId",habit).put("dayKey",today);mark.set("timeContext",context());mark.set("observedUndoIds",Json.array());
        commands.add(mark);
        var contribution=Json.object().put("type","habit.addContribution").put("habitId",quantity).put("contributionId",Json.id()).put("dayKey",today).put("amount","0.500");
        contribution.set("timeContext",context());commands.add(contribution);
        commands.add(Json.object().put("type","habit.delete").put("habitId",removed));
        commands.add(Json.object().put("type","tag.create").put("tagId",tag).put("name","Casa "+label).putNull("colorToken"));
        commands.add(taskCreate(task,"Pagar "+label,tag,today,now,null));
        var recurring=Json.object().put("seriesId",seriesId).put("rrule","FREQ=WEEKLY;COUNT=3").put("anchorDate",today);
        commands.add(taskCreate(series,"Regar "+label,tag,today,now,recurring));
        var complete=Json.object().put("type","task.complete").put("taskId",task).put("completedAt",now).put("dayKey",today);
        complete.set("timeContext",context());commands.add(complete);
        push(account.token(),commands);
        // A snapshot with every stream: snapshot rows and the derived rewards (habit records, protections).
        var snapshot=send("POST","sync/snapshots",account.token(),"{}",Map.of("X-Ritmo-Achievement-Rewards","1","X-Ritmo-Agenda","1"));
        assertThat(snapshot.statusCode()).as(snapshot.body()).isEqualTo(201);
        return new Seed(habit,quantity,removed,task,series,tag,label);
    }
    private static tools.jackson.databind.node.ObjectNode habitCreate(String id,String title,String type,String today) {
        var command=Json.object().put("type","habit.create").put("habitId",id).put("title",title).put("habitType",type).put("scheduleKind","daily")
            .put("startDayKey",today).putNull("iconKey").putNull("colorToken").put("sortOrder",0);
        command.set("timeContext",context());return command;
    }
    private static JsonNode taskCreate(String id,String title,String tag,String today,String now,JsonNode series) {
        var command=Json.object().put("type","task.create").put("taskId",id).put("title",title).putNull("notes").put("priority","high")
            .put("dueDate",today).putNull("dueAt").putNull("parentId").put("reminderEnabled",true).put("sortOrder",0).put("createdAt",now);
        command.set("tagIds",Json.array().add(tag));
        if(series!=null) command.set("series",series);
        return command;
    }

    // ---- Agenda against the simulated Google ----
    private void connect(Account account,String googleEmail,String eventTitle) throws Exception {
        var now=Instant.now().truncatedTo(ChronoUnit.SECONDS);
        var event=Json.object().put("id","evento-"+random()).put("status","confirmed").put("summary",eventTitle);
        event.set("start",Json.object().put("dateTime",now.plus(Duration.ofHours(2)).toString()));
        event.set("end",Json.object().put("dateTime",now.plus(Duration.ofHours(3)).toString()));
        GOOGLE.put(googleEmail,event);
        String url=call("POST","agenda/google/connect",account.token(),"{}",200).path("authorizationUrl").asString();
        String code=GOOGLE.consent(url,googleEmail,List.of(READONLY)),state=SimulatedGoogle.query(url).get("state");
        var callback=HttpClient.newHttpClient().send(HttpRequest.newBuilder(URI.create("http://127.0.0.1:"+port+"/api/v1/agenda/google/callback?code="+
            URLEncoder.encode(code,StandardCharsets.UTF_8)+"&state="+URLEncoder.encode(state,StandardCharsets.UTF_8))).GET().build(),HttpResponse.BodyHandlers.ofString());
        var link=SimulatedGoogle.query(callback.headers().firstValue("Location").orElseThrow());
        call("POST","agenda/google/complete",account.token(),Json.object().put("code",link.get("code")).put("state",link.get("state")).toString(),204);
        agenda.awaitRefreshes();
    }

    // ---- Database, as the owner (bypasses RLS) ----
    private static long count(String statement,String... args) throws SQLException {
        try(var connection=DriverManager.getConnection(POSTGRES.getJdbcUrl(),POSTGRES.getUsername(),POSTGRES.getPassword());var query=connection.prepareStatement(statement)) {
            for(int i=0;i<args.length;i++) query.setString(i+1,args[i]);
            try(var rows=query.executeQuery()) {rows.next();return rows.getLong(1);}
        }
    }
    private static JsonNode row(String statement,String... args) throws SQLException {
        try(var connection=DriverManager.getConnection(POSTGRES.getJdbcUrl(),POSTGRES.getUsername(),POSTGRES.getPassword());var query=connection.prepareStatement(statement)) {
            for(int i=0;i<args.length;i++) query.setString(i+1,args[i]);
            try(var rows=query.executeQuery()) {rows.next();return Json.read(rows.getString(1));}
        }
    }
    private static void sql(String statement,String... args) throws SQLException {
        try(var connection=DriverManager.getConnection(POSTGRES.getJdbcUrl(),POSTGRES.getUsername(),POSTGRES.getPassword());var update=connection.prepareStatement(statement)) {
            for(int i=0;i<args.length;i++) update.setString(i+1,args[i]);
            update.execute();
        }
    }
    /** Every base table of schema public, read from the catalog: a table added later is covered without touching this test. */
    private static List<String> tables(boolean withUserId) throws SQLException {
        var names=new ArrayList<String>();
        row("""
            select coalesce(jsonb_agg(t.table_name order by t.table_name),'[]') from information_schema.tables t
            where t.table_schema='public' and t.table_type='BASE TABLE' and t.table_name<>'flyway_schema_history'
            and (not ?::boolean or exists(select 1 from information_schema.columns c where c.table_schema='public' and c.table_name=t.table_name and c.column_name='user_id'))
            """,Boolean.toString(withUserId)).forEach(name->names.add(name.asString()));
        return names;
    }
    private static Map<String,Long> rowsOf(String user) throws SQLException {
        var counts=new TreeMap<String,Long>();
        for(String table:tables(true)) counts.put(table,count("select count(*) from public.\""+table+"\" where user_id=?::uuid",user));
        return counts;
    }
    /** Rows of any table whose text holds the value (an e-mail, a name, a title). */
    private static Map<String,Long> mentions(String value) throws SQLException {
        var found=new TreeMap<String,Long>();
        for(String table:tables(false)) {
            long n=count("select count(*) from public.\""+table+"\" x where strpos(lower(x::text),lower(?))>0",value);
            if(n>0) found.put(table,n);
        }
        return found;
    }
    private static void ownKey(String user) throws SQLException {
        sql("""
            insert into ai_provider_credentials(user_id,provider,model,key_ciphertext,key_last4,created_at,updated_at)
            values(?::uuid,'openrouter','openai/gpt-5-mini',decode(repeat('0a',60),'hex'),'9xYz',now(),now())
            """,user);
    }
    private void drain() {
        for(int run=0;run<200;run++) if(purge.run().status().equals("complete")) return;
        throw new AssertionError("purge did not drain");
    }

    @Test void deletionNeedsThePasswordAndTheTypedWordAndAWrongPasswordChangesNothing() throws Exception {
        var account=register("confirmar");
        var lowercase=delete(account.token(),PASSWORD,"excluir");
        assertThat(lowercase.statusCode()).isEqualTo(400);assertThat(error(Json.read(lowercase.body()))).isEqualTo("invalid_request");
        var missing=send("POST","account/delete",account.token(),Json.object().put("password",PASSWORD).toString(),Map.of());
        assertThat(missing.statusCode()).isEqualTo(400);
        // 403, never 401: the app reads 401 as a lost session.
        var wrong=delete(account.token(),"another-password","EXCLUIR");
        assertThat(wrong.statusCode()).isEqualTo(403);assertThat(error(Json.read(wrong.body()))).isEqualTo("invalid_credentials");
        var untouched=row("select jsonb_build_object('email',email,'deleted',deleted_at is not null,'revoked',(select count(*) from identity_sessions s where s.user_id=u.id and s.revoked_at is not null)) from users u where id=?::uuid",account.id());
        assertThat(untouched.path("email").asString()).isEqualTo(account.email());
        assertThat(untouched.path("deleted").asBoolean()).isFalse();assertThat(untouched.path("revoked").asInt()).isZero();
        login(account.email(),200);
        assertThat(refresh(account.session()).statusCode()).isEqualTo(200);
        call("POST","sync/snapshots",account.token(),"{}",201);
        // The typed word and the right password delete it.
        assertThat(delete(account.token(),PASSWORD,"EXCLUIR").statusCode()).isEqualTo(204);
        var gone=row("select jsonb_build_object('email',email,'key',email_key,'hash',password_hash,'name',display_name,'deleted',deleted_at is not null,'purged',purged_at is not null) from users where id=?::uuid",account.id());
        assertThat(gone.path("email").asString()).startsWith("deleted:").doesNotContain("@").isEqualTo(gone.path("key").asString());
        assertThat(gone.path("hash").asString()).isEqualTo("!");
        assertThat(gone.path("name").asString()).isEqualTo("Conta excluída");
        assertThat(gone.path("deleted").asBoolean()).isTrue();assertThat(gone.path("purged").asBoolean()).isFalse();
        assertThat(count("select count(*) from identity_sessions where user_id=?::uuid and revoked_at is null",account.id())).isZero();
        assertThat(count("select count(*) from identity_refresh_tokens where user_id=?::uuid and revoked_at is null",account.id())).isZero();
    }

    @Test void passwordAttemptsHaveTheirOwnLimitPerAccount() throws Exception {
        var account=register("limite");var other=register("limite-outra");
        for(int attempt=0;attempt<5;attempt++) assertThat(delete(account.token(),"another-password","EXCLUIR").statusCode()).isEqualTo(403);
        var limited=delete(account.token(),PASSWORD,"EXCLUIR");
        assertThat(limited.statusCode()).isEqualTo(429);assertThat(error(Json.read(limited.body()))).isEqualTo("rate_limited");
        assertThat(limited.headers().firstValue("Retry-After")).isPresent();
        assertThat(count("select count(*) from users where id=?::uuid and deleted_at is null",account.id())).isOne();
        // The quota is the account's: another account deletes normally, and the limited one still works.
        deleted(other);
        call("POST","sync/snapshots",account.token(),"{}",201);
    }

    @Test void otherDevicesLearnTheDeletionAndTheSameEmailStartsAnEmptyAccount() throws Exception {
        var account=register("aparelhos");
        seed(account,"Ap"+random());
        var second=login(account.email(),200);
        deleted(account);
        // Refresh from any device, before and after its revocation, says the account is gone.
        for(var session:List.of(second,account.session())) {
            var answer=refresh(session);
            assertThat(answer.statusCode()).isEqualTo(401);assertThat(error(Json.read(answer.body()))).isEqualTo("account_deleted");
        }
        // The access token still within its 15 minutes reaches nothing.
        String access=second.path("accessToken").asString();
        for(var attempt:List.of(send("GET","account/export",access,null,Map.of()),send("POST","sync/snapshots",access,"{}",Map.of()),
            send("GET","sync/pull?cursor=x",access,null,Map.of()),send("POST","account/delete",access,Json.object().put("password",PASSWORD).put("confirmation","EXCLUIR").toString(),Map.of()))) {
            assertThat(attempt.statusCode()).as(attempt.body()).isEqualTo(401);assertThat(error(Json.read(attempt.body()))).isEqualTo("account_deleted");
        }
        call("POST","auth/revoke",null,Json.object().put("revokeToken",second.path("revokeToken").asString()).toString(),204);
        call("POST","auth/revoke",null,Json.object().put("revokeToken",account.session().path("revokeToken").asString()).toString(),204);
        assertThat(error(login(account.email(),401))).isEqualTo("invalid_credentials");
        // Q353: the same e-mail registers at once and starts empty.
        var again=call("POST","auth/register",null,Json.object().put("email",account.email()).put("password",PASSWORD).put("displayName","Nova")
            .put("deviceId",Json.id()).toString(),201);
        assertThat(again.path("accountId").asString()).isNotEqualTo(account.id());
        var export=call("GET","account/export",again.path("accessToken").asString(),null,200);
        assertThat(export.path("email").asString()).isEqualTo(account.email());
        assertThat(export.path("entities").size()).isZero();
        assertThat(export.at("/profile/displayName").asString()).isEqualTo("Nova");
        // After the purge, the kept sessions still answer account_deleted until they expire.
        drain();
        var late=refresh(second);
        assertThat(late.statusCode()).isEqualTo(401);assertThat(error(Json.read(late.body()))).isEqualTo("account_deleted");
        login(account.email(),200);
    }

    @Test void deletionErasesTheGoogleGrantAndRevokesItAtGoogleEvenWhenGoogleFails() throws Exception {
        var account=register("google");
        connect(account,"google-"+random()+"@example.test","Consulta");
        assertThat(count("select count(*) from calendar_accounts where user_id=?::uuid and refresh_token_ciphertext is not null",account.id())).isOne();
        int revoked=GOOGLE.revoked.size();
        deleted(account);
        // Erased with the deletion's answer; the revocation at Google follows on the Agenda's worker.
        assertThat(count("select count(*) from calendar_accounts where user_id=?::uuid and (refresh_token_ciphertext is not null or deleted_at is null)",account.id())).isZero();
        assertThat(count("select count(*) from calendars where user_id=?::uuid and watch_channel_id is not null",account.id())).isZero();
        agenda.awaitRefreshes();
        assertThat(GOOGLE.revoked).hasSize(revoked+1);assertThat(GOOGLE.revoked.getLast()).startsWith("refresh-secret-");

        var failing=register("google-falha");
        connect(failing,"google-falha-"+random()+"@example.test","Reunião");
        int failed=GOOGLE.failedRevocations.size();
        GOOGLE.revocationUnavailable=true;
        try {
            deleted(failing);
            agenda.awaitRefreshes();
        } finally {GOOGLE.revocationUnavailable=false;}
        assertThat(GOOGLE.failedRevocations).hasSize(failed+1);
        assertThat(count("select count(*) from users where id=?::uuid and deleted_at is not null",failing.id())).isOne();
        assertThat(count("select count(*) from calendar_accounts where user_id=?::uuid and refresh_token_ciphertext is not null",failing.id())).isZero();
        assertThat(error(Json.read(refresh(failing.session()).body()))).isEqualTo("account_deleted");
    }

    @Test void purgeErasesEveryRowWithTheAccountsUserIdAndLeavesTheOtherAccountIntact() throws Exception {
        var a=register("expurgo-a");var b=register("expurgo-b");
        var seedA=seed(a,"Xa"+random());seed(b,"Xb"+random());
        String googleA="google-a-"+random()+"@example.test";
        connect(a,googleA,"Evento "+seedA.label());connect(b,"google-b-"+random()+"@example.test","Evento B");
        // Identity's own rows: a password link and a web reservation that expected this account.
        sql("insert into identity_password_resets(user_id,id,token_hash,expires_at) values(?::uuid,?::uuid,sha256(convert_to(?,'UTF8')),now()+interval '1 hour')",a.id(),Json.id(),random());
        String installation=Json.id();
        sql("insert into identity_web_installations(installation_id,created_at) values(?::uuid,now())",installation);
        sql("""
            insert into identity_web_contexts(context_id,installation_id,attempt_id,expected_account_id,state,ticket_issued_at,reservation_expires_at,close_expires_at)
            values(?::uuid,?::uuid,?::uuid,?::uuid,'reserved',now(),now()+interval '600 seconds',now()+interval '2184 hours')
            """,Json.id(),installation,Json.id(),a.id());
        // The assistant's audit trail, quota and idempotency record (issue assistente/02), holding the account's words.
        String conversation=Json.id();
        sql("""
            insert into assistant_actions(user_id,id,conversation_id,proposal_index,input_mode,transcript,tool_name,tool_args,status,provider,model,
             tokens_in,tokens_out,latency_ms,created_at,updated_at)
            values(?::uuid,?::uuid,?::uuid,0,'text',?,'create_task',jsonb_build_object('title',?),'proposed','anthropic','assistant-v1:claude-opus-5-5',10,5,300,now(),now())
            """,a.id(),conversation,conversation,"Criar "+seedA.label(),seedA.label());
        sql("insert into ai_usage_quota(user_id,period_day_key,requests_count,tokens_total,updated_at) values(?::uuid,current_date,1,15,now())",a.id());
        sql("insert into ai_interpret_requests(user_id,id,payload_hash,response,created_at) values(?::uuid,?::uuid,sha256(convert_to(?,'UTF8')),jsonb_build_object('title',?),now())",
            a.id(),conversation,random(),seedA.label());
        sql("update users set ai_consent_at=now(),ai_consent_provider='anthropic',ai_consent_fallback='openai' where id=?::uuid",a.id());
        // The person's own AI key (issue assistente/05).
        ownKey(a.id());ownKey(b.id());
        var before=rowsOf(a.id());
        // The fixture reaches every module: otherwise an empty table would pass for a purged one.
        assertThat(before.entrySet().stream().filter(e->e.getValue()>0).map(Map.Entry::getKey).toList()).contains(
            "habits","habit_day_states","habit_binary_facts","habit_rules","habit_contributions","xp_events","xp_award_decisions","xp_transitions",
            "xp_daily_budgets","tasks","task_series","tags","task_tags","calendar_accounts","calendars","calendar_events","sync_account_state",
            "sync_operation_receipts","sync_batches","sync_changes","sync_deleted_ids","sync_snapshots","sync_snapshot_items",
            "identity_sessions","identity_refresh_tokens","identity_password_resets","assistant_actions","ai_usage_quota","ai_interpret_requests","ai_provider_credentials");
        var otherBefore=rowsOf(b.id());

        deleted(a);
        // REQ-CTA-011: the own AI key goes with the confirmation, before any purge.
        assertThat(count("select count(*) from ai_provider_credentials where user_id=?::uuid",a.id())).isZero();
        assertThat(count("select count(*) from ai_provider_credentials where user_id=?::uuid",b.id())).isOne();
        drain();

        var after=rowsOf(a.id());
        for(var entry:after.entrySet()) {
            if(entry.getKey().equals("identity_sessions")||entry.getKey().equals("identity_refresh_tokens")) continue;
            assertThat(entry.getValue()).as(entry.getKey()).isZero();
        }
        assertThat(after.get("identity_sessions")).isPositive();
        assertThat(count("select count(*) from identity_web_contexts where installation_id=?::uuid or expected_account_id=?::uuid or user_id=?::uuid",installation,a.id(),a.id())).isZero();
        assertThat(count("select count(*) from identity_web_installations where installation_id=?::uuid",installation)).isZero();
        // Nothing anywhere still holds the account's e-mail, name, titles or Google account.
        for(String value:List.of(a.email(),a.name(),seedA.label(),googleA)) assertThat(mentions(value)).as(value).isEmpty();
        var tombstone=row("select jsonb_build_object('email',email,'name',display_name,'tz',timezone,'onboarded',onboarded_at,'purged',purged_at is not null,'consent',ai_consent_at is not null or ai_consent_provider is not null or ai_consent_fallback is not null) from users where id=?::uuid",a.id());
        assertThat(tombstone.path("consent").asBoolean()).isFalse();
        assertThat(tombstone.path("email").asString()).startsWith("deleted:");
        assertThat(tombstone.path("name").asString()).isEqualTo("Conta excluída");
        assertThat(tombstone.path("purged").asBoolean()).isTrue();
        // The other account keeps every row and keeps working.
        assertThat(rowsOf(b.id())).isEqualTo(otherBefore);
        call("POST","sync/snapshots",b.token(),"{}",201);
    }

    @Test void purgeRunsInBoundedBatchesIsIdempotentAndRemovesSessionsOnlyAfterTheyExpire() throws Exception {
        drain();
        var accounts=new ArrayList<Account>();
        for(int i=0;i<3;i++) {
            var account=register("lote");
            push(account.token(),List.of(habitCreate(Json.id(),"Hábito "+random(),"binary",today())));
            accounts.add(account);deleted(account);
        }
        var first=purge.run();
        assertThat(first.purged()).isEqualTo(2);assertThat(first.status()).isEqualTo("pending");
        var second=purge.run();
        assertThat(second.purged()).isEqualTo(1);assertThat(second.status()).isEqualTo("complete");
        var marks=new LinkedHashMap<String,String>();
        for(var account:accounts) {
            assertThat(count("select count(*) from habits where user_id=?::uuid",account.id())).isZero();
            marks.put(account.id(),row("select to_jsonb(purged_at) from users where id=?::uuid",account.id()).asString());
        }
        // Idempotent: a run with nothing pending changes nothing.
        var third=purge.run();
        assertThat(third.purged()).isZero();assertThat(third.failed()).isZero();assertThat(third.status()).isEqualTo("complete");
        for(var account:accounts) assertThat(row("select to_jsonb(purged_at) from users where id=?::uuid",account.id()).asString()).isEqualTo(marks.get(account.id()));
        // Sessions of purged accounts stay while they could still be presented.
        for(var account:accounts) assertThat(count("select count(*) from identity_sessions where user_id=?::uuid",account.id())).isOne();
        var live=register("viva");
        for(var account:accounts) {
            sql("update identity_sessions set expires_at=now()-interval '1 second' where user_id=?::uuid",account.id());
            sql("update identity_refresh_tokens set expires_at=now()-interval '1 second' where user_id=?::uuid",account.id());
        }
        // An expired session of an account that was not deleted is none of the purge's business.
        sql("update identity_sessions set expires_at=now()-interval '1 second' where user_id=?::uuid",live.id());
        sql("update identity_refresh_tokens set expires_at=now()-interval '1 second' where user_id=?::uuid",live.id());
        var sweep=purge.run();
        assertThat(sweep.sessionsRemoved()).isGreaterThanOrEqualTo(3);
        for(var account:accounts) {
            assertThat(count("select count(*) from identity_sessions where user_id=?::uuid",account.id())).isZero();
            assertThat(count("select count(*) from identity_refresh_tokens where user_id=?::uuid",account.id())).isZero();
            assertThat(error(Json.read(refresh(account.session()).body()))).isEqualTo("session_invalid");
        }
        assertThat(count("select count(*) from identity_sessions where user_id=?::uuid",live.id())).isOne();
        assertThat(count("select count(*) from users where id=?::uuid",accounts.getFirst().id())).isOne();
    }

    @Test void exportFollowsTheContractWithTheAccountsDataOnlyAndWithoutEventsTombstonesOrSyncRecords() throws Exception {
        var a=register("exporta-a");var b=register("exporta-b");
        var seedA=seed(a,"Ea"+random());var seedB=seed(b,"Eb"+random());
        connect(a,"google-e-"+random()+"@example.test","Evento "+seedA.label());
        assertThat(count("select count(*) from calendar_events where user_id=?::uuid",a.id())).isPositive();
        var response=send("GET","account/export",a.token(),null,Map.of());
        assertThat(response.statusCode()).as(response.body()).isEqualTo(200);
        assertThat(response.headers().firstValue("Cache-Control")).hasValue("no-store");
        assertThat(response.headers().firstValue("Content-Disposition").orElseThrow()).startsWith("attachment");
        var export=Json.read(response.body());
        assertThatCode(()->new dev.ritmo.shared.Contract().validate("AccountExport",export)).doesNotThrowAnyException();
        assertThat(export.path("format").asString()).isEqualTo("ritmo-export-v1");
        assertThat(export.path("accountId").asString()).isEqualTo(a.id());
        assertThat(export.path("email").asString()).isEqualTo(a.email());
        assertThat(export.at("/profile/accountId").asString()).isEqualTo(a.id());
        assertThat(export.at("/profile/displayName").asString()).isEqualTo(a.name());
        var kinds=new HashMap<String,Integer>();
        export.path("entities").forEach(entity->kinds.merge(entity.path("kind").asString(),1,Integer::sum));
        assertThat(kinds.keySet()).contains("habit","habitDay","habitRule","habitContribution","task","taskSeries","tag","xpGrant","xpDecision",
            "xpBudget","xpTransition","calendarAccount","calendar").doesNotContain("calendarEvent","tombstone","profile");
        String text=response.body();
        assertThat(text).contains("Caminhar "+seedA.label(),"Pagar "+seedA.label(),"Casa "+seedA.label())
            .doesNotContain("Evento "+seedA.label()).doesNotContain(seedA.removedHabit())
            .doesNotContain("refresh-secret").doesNotContain("password").doesNotContain("operationResults");
        // Isolation: nothing of the other account, which exports its own.
        assertThat(text).doesNotContain(b.id(),b.email(),seedB.label(),seedB.habit(),seedB.task());
        var other=call("GET","account/export",b.token(),null,200);
        assertThat(other.toString()).contains("Caminhar "+seedB.label()).doesNotContain(a.id(),a.email(),seedA.label());
        // The export is heavy: three per account every 15 minutes.
        call("GET","account/export",a.token(),null,200);call("GET","account/export",a.token(),null,200);
        var limited=send("GET","account/export",a.token(),null,Map.of());
        assertThat(limited.statusCode()).isEqualTo(429);assertThat(error(Json.read(limited.body()))).isEqualTo("rate_limited");
    }
}
