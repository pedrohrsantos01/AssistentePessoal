package dev.ritmo.aiorchestrator;

import static dev.ritmo.aiorchestrator.AssistantFixtures.request;
import static org.assertj.core.api.Assertions.assertThat;

import dev.ritmo.shared.Contract;
import dev.ritmo.shared.Json;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.testcontainers.postgresql.PostgreSQLContainer;
import tools.jackson.databind.JsonNode;

/**
 * REQ-IA-023 over HTTP (issue assistente/08): the main provider (anthropic-messages) and the fallback (openai-compatible) are
 * two fixture servers on 127.0.0.1. The consent names both, and the audit records the one that answered.
 */
@SpringBootTest(webEnvironment=SpringBootTest.WebEnvironment.RANDOM_PORT,properties={"ritmo.ai.provider=anthropic",
    "ritmo.ai.api-key="+AssistantFallbackTests.KEY,"ritmo.ai.fallback.provider=openai",
    "ritmo.ai.fallback.api-key="+AssistantFallbackTests.KEY,"ritmo.ai.daily-quota=20","ritmo.ai.timeout-ms=4000"})
class AssistantFallbackTests {
    static final String KEY="sk-fixture-assistant-key";
    static final PostgreSQLContainer POSTGRES=new PostgreSQLContainer("postgres@sha256:5a5a84b19854a9ffaa54082c166ff4ec27473a361e496e5ea167f298f2da9722");
    static final FixtureProvider MAIN=new FixtureProvider();
    static final FixtureProvider FALLBACK=new FixtureProvider();
    static {
        POSTGRES.start();
        try(var connection=DriverManager.getConnection(POSTGRES.getJdbcUrl(),POSTGRES.getUsername(),POSTGRES.getPassword());var statement=connection.createStatement()) {
            statement.execute("CREATE ROLE ritmo_domain LOGIN PASSWORD 'test-domain'; CREATE ROLE ritmo_identity LOGIN PASSWORD 'test-identity';");
        } catch(SQLException e) {throw new ExceptionInInitializerError(e);}
    }
    @DynamicPropertySource static void properties(DynamicPropertyRegistry properties) {
        properties.add("server.address",()->"127.0.0.1");
        properties.add("ritmo.sync-retention.enabled",()->false);
        for(String scope:List.of("api-ip","account","login","register","reset-request","reset-confirm","refresh","revoke","assistant"))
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
        properties.add("ritmo.ai.base-url",MAIN::origin);
        properties.add("ritmo.ai.fallback.base-url",FALLBACK::origin);
    }
    @LocalServerPort int port;
    private final Contract contract;
    AssistantFallbackTests() throws java.io.IOException {contract=new Contract();}
    @BeforeEach void freshProvider() {MAIN.received.clear();FALLBACK.received.clear();}

    record Account(String id,String token) {}

    private HttpResponse<String> send(String method,String path,String token,String body,Map<String,String> headers) throws Exception {
        var request=HttpRequest.newBuilder(URI.create("http://127.0.0.1:"+port+"/api/v1/"+path))
            .header("Content-Type","application/json").header("X-Ritmo-Protocol","m1.1").header("X-App-Version","0.1.0");
        if(token!=null) request.header("Authorization","Bearer "+token);
        headers.forEach(request::header);
        request.method(method,body==null?HttpRequest.BodyPublishers.noBody():HttpRequest.BodyPublishers.ofString(body));
        return HttpClient.newHttpClient().send(request.build(),HttpResponse.BodyHandlers.ofString());
    }
    private JsonNode call(String method,String path,String token,String body,int expected) throws Exception {
        var response=send(method,path,token,body,method.equals("POST")?Map.of("Idempotency-Key",Json.id()):Map.of());
        assertThat(response.statusCode()).as(method+" "+path+": "+response.body()).isEqualTo(expected);
        return response.body().isEmpty()?Json.object():Json.read(response.body());
    }
    private Account register(String prefix) throws Exception {
        var session=call("POST","auth/register",null,Json.object().put("email",prefix+Json.id()+"@example.test").put("password","fixture-password")
            .put("displayName","Pessoa").put("deviceId","01996300-0000-7000-8000-000000000002").toString(),201);
        return new Account(session.path("accountId").asString(),session.path("accessToken").asString());
    }
    private JsonNode status(Account account) throws Exception {
        var status=call("GET","ai/status",account.token(),null,200);
        assertThat(contract.accepts("AiStatus",status)).as(status.toString()).isTrue();
        return status;
    }
    private JsonNode consent(Account account,String body,int expected) throws Exception {
        var answer=call("PUT","me/consents",account.token(),body,expected);
        if(expected==200) assertThat(contract.accepts("ConsentsResponse",answer)).as(answer.toString()).isTrue();
        return answer;
    }
    private void grant(Account account) throws Exception {consent(account,"{\"ai\":{\"granted\":true,\"provider\":\"anthropic\",\"fallback\":\"openai\"}}",200);}
    private HttpResponse<String> interpret(Account account,String key,JsonNode body) throws Exception {
        return send("POST","ai/interpret",account.token(),body.toString(),Map.of("Idempotency-Key",key));
    }
    private JsonNode interpreted(Account account,String key,JsonNode body) throws Exception {
        var response=interpret(account,key,body);
        assertThat(response.statusCode()).as(response.body()).isEqualTo(200);
        var answer=Json.read(response.body());
        assertThat(contract.accepts("AiInterpretResponse",answer)).as(answer.toString()).isTrue();
        return answer;
    }
    private static String error(HttpResponse<String> response) {return Json.read(response.body()).at("/error/code").asString();}
    private String pullCursor(Account account) throws Exception {
        var manifest=call("POST","sync/snapshots",account.token(),"{}",201);
        return call("GET","sync/snapshots/"+manifest.path("snapshotId").asString()+"?cursor="+manifest.path("firstPageCursor").asString(),account.token(),null,200)
            .path("pullCursor").asString();
    }
    private List<JsonNode> pull(Account account,String cursor) throws Exception {
        var page=call("GET","sync/pull?cursor="+cursor,account.token(),null,200);
        assertThat(contract.accepts("PullResponse",page)).as(page.toString()).isTrue();
        var changes=new ArrayList<JsonNode>();page.path("changes").forEach(changes::add);
        return changes;
    }
    private static Connection owner() throws SQLException {return DriverManager.getConnection(POSTGRES.getJdbcUrl(),POSTGRES.getUsername(),POSTGRES.getPassword());}
    private static JsonNode row(String sql,String... args) throws SQLException {
        try(var connection=owner();var statement=connection.prepareStatement(sql)) {
            for(int i=0;i<args.length;i++) statement.setString(i+1,args[i]);
            try(var rows=statement.executeQuery()) {rows.next();return Json.read(rows.getString(1));}
        }
    }
    private static void execute(String sql,String... args) throws SQLException {
        try(var connection=owner();var statement=connection.prepareStatement(sql)) {
            for(int i=0;i<args.length;i++) statement.setString(i+1,args[i]);
            statement.execute();
        }
    }
    private static JsonNode actions(String user) throws SQLException {
        return row("""
            select coalesce(jsonb_agg(jsonb_build_object('id',id,'index',proposal_index,'tool',tool_name,'status',status,'error',error,'provider',provider,
             'model',model,'transcript',transcript,'args',tool_args,'tokensIn',tokens_in,'entityType',entity_type,'entityId',entity_id,'tap',tap_to_saved_ms)
             order by proposal_index),'[]') from assistant_actions where user_id=?::uuid
            """,user);
    }

    @Test void theStatusShowsBothAndTheConsentMustNameBoth() throws Exception {
        var account=register("dois");
        var status=status(account);
        assertThat(status.at("/provider/id").asString()).isEqualTo("anthropic");
        assertThat(status.path("fallback")).isEqualTo(Json.read("{\"id\":\"openai\",\"label\":\"OpenAI\",\"country\":\"US\"}"));
        for(String incomplete:List.of("null","\"deepseek\"")) {
            var refused=send("PUT","me/consents",account.token(),"{\"ai\":{\"granted\":true,\"provider\":\"anthropic\",\"fallback\":"+incomplete+"}}",Map.of());
            assertThat(refused.statusCode()).isEqualTo(409);assertThat(error(refused)).isEqualTo("ai_provider_changed");
        }
        grant(account);
        assertThat(status(account).path("aiConsentProvider").asString()).isEqualTo("anthropic");
        consent(account,"{\"ai\":{\"granted\":false}}",200);
        assertThat(row("select to_jsonb(ai_consent_fallback is null) from users where id=?::uuid",account.id()).asBoolean()).isTrue();
    }
    @Test void aConsentWithoutTheNewFallbackIsAskedAgainAndASwapKeepsIt() throws Exception {
        var account=register("antes");
        String cursor=pullCursor(account);
        execute("update users set ai_consent_at=now(),ai_consent_provider='anthropic' where id=?::uuid",account.id());
        var refused=interpret(account,Json.id(),request("cria comprar pão"));
        assertThat(refused.statusCode()).isEqualTo(403);assertThat(error(refused)).isEqualTo("ai_consent_required");
        assertThat(MAIN.received).isEmpty();assertThat(FALLBACK.received).isEmpty();
        assertThat(pull(account,cursor)).hasSize(1);
        // The two were the other way around when the person consented: the same companies, the same consent.
        execute("update users set ai_consent_at=now(),ai_consent_provider='openai',ai_consent_fallback='anthropic' where id=?::uuid",account.id());
        assertThat(status(account).path("aiConsentProvider").asString()).isEqualTo("openai");
        assertThat(pull(account,cursor)).hasSize(1);
    }
    @Test void whenTheMainProviderIsOutTheFallbackAnswersTheSameRequest() throws Exception {
        var account=register("reserva");grant(account);
        MAIN.reply(529,"anthropic/error-529");FALLBACK.reply("openai/single-call");
        var answer=interpreted(account,Json.id(),request("cria comprar pão"));
        assertThat(answer.path("proposals")).hasSize(1);
        assertThat(MAIN.received).hasSize(1);assertThat(FALLBACK.received).hasSize(1);
        var audit=actions(account.id()).get(0);
        assertThat(audit.path("provider").asString()).isEqualTo("openai");
        assertThat(audit.path("model").asString()).isEqualTo("assistant-v1:gpt-5-mini");
        // The main one rests: the next request goes straight to the fallback.
        FALLBACK.reply("openai/single-call");
        interpreted(account,Json.id(),request("cria comprar leite"));
        assertThat(MAIN.received).hasSize(1);assertThat(FALLBACK.received).hasSize(2);
        assertThat(row("select to_jsonb(requests_count) from ai_usage_quota where user_id=?::uuid",account.id()).asInt()).isEqualTo(2);
    }
}
