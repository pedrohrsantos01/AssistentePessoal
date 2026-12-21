package dev.ritmo.aiorchestrator;

import static dev.ritmo.aiorchestrator.AssistantFixtures.request;
import static org.assertj.core.api.Assertions.assertThat;

import dev.ritmo.shared.Contract;
import dev.ritmo.shared.Json;
import dev.ritmo.shared.SecretCipher;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.Base64;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.testcontainers.postgresql.PostgreSQLContainer;
import tools.jackson.databind.JsonNode;

/**
 * REQ-IA-019/020 over HTTP (issue assistente/05): the person's own key. SERVER plays the server's main provider and fallback,
 * OWN every provider reached with a person's key; both are fixtures on 127.0.0.1. The daily quota is 1, so any use of it shows.
 */
@SpringBootTest(webEnvironment=SpringBootTest.WebEnvironment.RANDOM_PORT,properties={"ritmo.ai.provider=anthropic",
    "ritmo.ai.api-key="+OwnKeyApiTests.SERVER_KEY,"ritmo.ai.fallback.provider=openai","ritmo.ai.fallback.api-key="+OwnKeyApiTests.SERVER_KEY,
    "ritmo.ai.daily-quota=1","ritmo.ai.timeout-ms=2500"})
@ExtendWith(OutputCaptureExtension.class)
class OwnKeyApiTests {
    static final String SERVER_KEY="sk-fixture-server-key",KEY="sk-or-v1-fixture-person-key-0000-9xYz";
    static final PostgreSQLContainer POSTGRES=new PostgreSQLContainer("postgres@sha256:5a5a84b19854a9ffaa54082c166ff4ec27473a361e496e5ea167f298f2da9722");
    static final FixtureProvider SERVER=new FixtureProvider();
    static final FixtureProvider OWN=new FixtureProvider();
    /** The addresses are the presets' in production, without any setting; only this bean points them at the fixture. */
    @TestConfiguration static class Local {
        @Bean @Primary ProviderAddress localAddress() {
            return preset->OWN.origin()+(preset.protocol()==ProviderPreset.Protocol.OPENAI_COMPATIBLE?"/v1":"");
        }
    }
    private static String sealing(int fill) {byte[] key=new byte[32];java.util.Arrays.fill(key,(byte)fill);return Base64.getEncoder().encodeToString(key);}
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
        properties.add("ritmo.ai.credential-key",()->"k2:"+sealing(2)+",k1:"+sealing(1));
        properties.add("ritmo.ai.base-url",SERVER::origin);
        properties.add("ritmo.ai.fallback.base-url",SERVER::origin);
    }
    @LocalServerPort int port;
    private final Contract contract;
    OwnKeyApiTests() throws java.io.IOException {contract=new Contract();}
    @BeforeEach void freshProvider() {SERVER.received.clear();OWN.received.clear();}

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
    private void grant(Account account,String provider,String fallback) throws Exception {
        consent(account,Json.object().set("ai",Json.object().put("granted",true).put("provider",provider).put("fallback",fallback)).toString(),200);
    }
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

    private static String body(String provider,String model,String key) {
        var body=Json.object().put("provider",provider);
        if(model!=null) body.put("model",model);
        if(key!=null) body.put("key",key);
        return body.toString();
    }
    private JsonNode state(Account account) throws Exception {return valid("AiCredentialState",call("GET","ai/credential",account.token(),null,200));}
    private JsonNode valid(String schema,JsonNode answer) {
        assertThat(contract.accepts(schema,answer)).as(answer.toString()).isTrue();return answer;
    }
    private JsonNode saved(Account account,String provider,String model,String key) throws Exception {
        OWN.reply(provider.equals("anthropic")?"anthropic/check-call":"openai/check-call");
        return valid("AiCredentialState",call("PUT","ai/credential",account.token(),body(provider,model,key),200));
    }
    private void refused(HttpResponse<String> response,int status,String code) {
        assertThat(response.statusCode()+":"+error(response)).isEqualTo(status+":"+code);
        assertThat(response.body()).doesNotContain(KEY).doesNotContain("9xYz");
        assertThat(contract.accepts("ApiError",Json.read(response.body()))).as(response.body()).isTrue();
    }
    private static int stored(Account account) throws SQLException {
        return row("select to_jsonb(count(*)) from ai_provider_credentials where user_id=?::uuid",account.id()).asInt();
    }

    @Test void theChoiceStartsAtOpenRouterAndTheListHasOnlyModelsWithTools() throws Exception {
        var account=register("lista");
        var state=state(account);
        assertThat(state.path("available").asBoolean()).isTrue();assertThat(state.path("credential").isNull()).isTrue();
        assertThat(state.path("providers")).extracting(p->p.path("id").asString()+":"+p.path("country").asString())
            .containsExactly("openrouter:US","anthropic:US","openai:US","deepseek:CN");
        OWN.reply("openai/models-openrouter");
        var models=valid("AiModelsResponse",call("POST","ai/credential/models",account.token(),body("openrouter",null,KEY),200));
        assertThat(models.path("models")).extracting(m->m.path("id").asString()).containsExactly("anthropic/claude-opus-5-5","openai/gpt-5-mini");
        assertThat(OWN.last().headers().get("authorization")).isEqualTo("Bearer "+KEY);
        // Listing stores nothing; nobody chooses an address, and an unknown provider is not one.
        assertThat(stored(account)).isZero();
        assertThat(send("POST","ai/credential/models",account.token(),body("gemini",null,KEY),Map.of()).statusCode()).isEqualTo(400);
        assertThat(send("PUT","ai/credential",account.token(),"{\"provider\":\"openai\",\"model\":\"m\",\"key\":\""+KEY+"\",\"baseUrl\":\"http://127.0.0.1:1\"}",Map.of()).statusCode()).isEqualTo(400);
        OWN.reply(401,"openai/error-401");
        refused(send("POST","ai/credential/models",account.token(),body("openai",null,KEY),Map.of()),422,"ai_key_rejected");
    }

    @Test void theOwnProviderAnswersAloneWithoutQuotaAndTheKeyNeverComesBack(CapturedOutput output) throws Exception {
        var account=register("propria");grant(account,"anthropic","openai");
        String cursor=pullCursor(account);
        var state=saved(account,"openrouter","anthropic/claude-opus-5-5",KEY);
        assertThat(state.path("credential").path("keyLast4").asString()).isEqualTo("9xYz");
        assertThat(state.at("/credential/provider/id").asString()).isEqualTo("openrouter");
        // The test asked for a real tool call, with nothing of the person in it.
        var check=OWN.last();
        assertThat(check.path()).isEqualTo("/v1/chat/completions");assertThat(check.body().at("/tools/0/function/name").asString()).isEqualTo("confirm_ready");
        assertThat(check.body().at("/provider/data_collection").asString()).isEqualTo("deny");

        // OpenRouter is a new company: the consent went with the save, and the profile told the other devices.
        var changes=pull(account,cursor);
        assertThat(changes).hasSize(1);assertThat(changes.getFirst().at("/entities/0/value/aiConsentProvider").isNull()).isTrue();
        assertThat(changes.toString()).doesNotContain("9xYz");
        var status=status(account);
        assertThat(status.at("/provider/id").asString()).isEqualTo("openrouter");
        assertThat(status.path("fallback").isNull()).isTrue();assertThat(status.path("quota").isNull()).isTrue();
        assertThat(status.path("available").asBoolean()).isTrue();assertThat(status.path("aiConsentAt").isNull()).isTrue();
        assertThat(error(interpret(account,Json.id(),request("cria comprar pão")))).isEqualTo("ai_consent_required");
        assertThat(error(send("PUT","me/consents",account.token(),"{\"ai\":{\"granted\":true,\"provider\":\"anthropic\",\"fallback\":\"openai\"}}",Map.of()))).isEqualTo("ai_provider_changed");
        grant(account,"openrouter",null);

        // Three requests against a daily quota of 1: none counted, none at the server's provider.
        for(int i=0;i<3;i++) {OWN.reply("openai/single-call");interpreted(account,Json.id(),request("conclui o mercado"));}
        assertThat(SERVER.received).isEmpty();
        assertThat(OWN.last().headers().get("authorization")).isEqualTo("Bearer "+KEY);
        assertThat(row("select to_jsonb(count(*)) from ai_usage_quota where user_id=?::uuid",account.id()).asInt()).isZero();
        var audit=actions(account.id());
        assertThat(audit).hasSize(3).allSatisfy(r->{
            assertThat(r.path("provider").asString()).isEqualTo("openrouter");assertThat(r.path("model").asString()).isEqualTo("assistant-v1:anthropic/claude-opus-5-5");
        });

        // Nowhere: answers, export, snapshot, the database in clear text, the log.
        var export=send("GET","account/export",account.token(),null,Map.of());
        assertThat(export.statusCode()).isEqualTo(200);
        var manifest=call("POST","sync/snapshots",account.token(),"{}",201);
        var page=send("GET","sync/snapshots/"+manifest.path("snapshotId").asString()+"?cursor="+manifest.path("firstPageCursor").asString(),account.token(),null,Map.of());
        for(String text:List.of(state.toString(),state(account).toString(),status(account).toString(),export.body(),page.body())) assertThat(text).doesNotContain(KEY).doesNotContain(KEY.substring(0,20));
        for(String text:List.of(export.body(),page.body())) assertThat(text).doesNotContain("9xYz");
        assertThat(everyRow()).doesNotContain(KEY).doesNotContain(HexFormat.of().formatHex(KEY.getBytes(java.nio.charset.StandardCharsets.UTF_8)));
        assertThat(output.getAll()).doesNotContain(KEY).doesNotContain("9xYz");
    }
    private static String everyRow() throws SQLException {
        var text=new StringBuilder();
        try(var connection=owner();var statement=connection.createStatement()) {
            var tables=new ArrayList<String>();
            try(var rows=statement.executeQuery("select table_name from information_schema.tables where table_schema='public' and table_type='BASE TABLE'")) {while(rows.next()) tables.add(rows.getString(1));}
            assertThat(tables).contains("ai_provider_credentials");
            for(String table:tables) try(var rows=statement.executeQuery("select coalesce(string_agg(x::text,' '),'') from public.\""+table+"\" x")) {rows.next();text.append(rows.getString(1));}
        }
        return text.toString();
    }

    @Test void aFailureOfTheOwnProviderNamesItselfAndNeverFallsBackToTheServer(CapturedOutput output) throws Exception {
        var account=register("falha");
        saved(account,"deepseek","deepseek-chat",KEY);grant(account,"deepseek",null);
        // The server's provider is ready to answer; nobody may ask it.
        OWN.reply(401,"openai/error-401").reply(402,"openai/error-402").reply(429,"openai/error-429").reply(404,"openai/error-404").reply(500,"openai/error-500").reply("openai/refusal");
        for(String expected:List.of("422:ai_key_rejected","422:ai_key_quota","422:ai_key_quota","422:ai_model_unsupported","503:ai_unavailable","502:ai_invalid_output")) {
            var answer=interpret(account,Json.id(),request("oi"));
            assertThat(answer.statusCode()+":"+error(answer)).isEqualTo(expected);
            assertThat(answer.body()).doesNotContain(KEY).doesNotContain("Incorrect API key");
        }
        OWN.reply(200,"openai/single-call",4000);
        refused(interpret(account,Json.id(),request("oi")),504,"ai_timeout");
        assertThat(SERVER.received).isEmpty();
        assertThat(row("select to_jsonb(count(*)) from ai_usage_quota where user_id=?::uuid",account.id()).asInt()).isZero();
        assertThat(state(account).at("/credential/model").asString()).isEqualTo("deepseek-chat");
        assertThat(output.getAll()).doesNotContain(KEY);
    }

    @Test void aKeyOrAModelThatFailsTheTestIsNotSavedAndKeepsTheOneBefore() throws Exception {
        var account=register("teste");
        for(var attempt:List.of(Map.entry("openai/error-401",401),Map.entry("openai/error-402",402),Map.entry("openai/check-text",200),Map.entry("openai/length",200),Map.entry("openai/error-404",404))) {
            OWN.reply(attempt.getValue(),attempt.getKey());
            String code=attempt.getValue()==401?"ai_key_rejected":attempt.getValue()==402?"ai_key_quota":"ai_model_unsupported";
            refused(send("PUT","ai/credential",account.token(),body("deepseek","deepseek-chat",KEY),Map.of()),422,code);
            assertThat(stored(account)).as(attempt.getKey()).isZero();
        }
        saved(account,"deepseek","deepseek-chat",KEY);
        OWN.reply(401,"openai/error-401");
        refused(send("PUT","ai/credential",account.token(),body("deepseek","deepseek-reasoner","sk-another-person-key-0000-9xYz"),Map.of()),422,"ai_key_rejected");
        assertThat(state(account).at("/credential/model").asString()).isEqualTo("deepseek-chat");
        // Another model without typing the key again, tested with the stored one; another provider needs its own key.
        var changed=saved(account,"deepseek","deepseek-reasoner",null);
        assertThat(OWN.last().headers().get("authorization")).isEqualTo("Bearer "+KEY);
        assertThat(changed.at("/credential/model").asString()).isEqualTo("deepseek-reasoner");
        int calls=OWN.received.size();
        refused(send("PUT","ai/credential",account.token(),body("openrouter","openai/gpt-5-mini",null),Map.of()),409,"ai_key_required");
        refused(send("POST","ai/credential/models",account.token(),body("openai",null,null),Map.of()),409,"ai_key_required");
        assertThat(OWN.received).hasSize(calls);
    }

    @Test void aModelThatRefusesTheEffortIsAskedPlainlyAndTheChoiceIsRemembered() throws Exception {
        var account=register("esforco");
        OWN.reply(400,"openai/error-400");saved(account,"openai","gpt-4o-mini",KEY);grant(account,"openai",null);
        assertThat(OWN.received).hasSize(2);
        assertThat(OWN.received.get(0).body().path("reasoning_effort").asString()).isEqualTo("low");
        assertThat(OWN.received.get(1).body().has("reasoning_effort")).isFalse();
        assertThat(OWN.received.get(1).body().path("model").asString()).isEqualTo("gpt-4o-mini");
        OWN.reply("openai/single-call");interpreted(account,Json.id(),request("conclui o mercado"));
        assertThat(OWN.received).hasSize(3);assertThat(OWN.last().body().has("reasoning_effort")).isFalse();
    }

    @Test void theAnthropicProtocolWorksWithTheOwnKeyToo() throws Exception {
        var account=register("anthropic");
        saved(account,"anthropic","claude-opus-5-5",KEY);
        assertThat(OWN.last().path()).isEqualTo("/v1/messages");sentKey();
        grant(account,"anthropic",null);
        OWN.reply("anthropic/single-call");interpreted(account,Json.id(),request("conclui o mercado"));
        sentKey();assertThat(SERVER.received).isEmpty();
    }
    /** The SDK picks the header by the shape of the key; either way it is the person's. */
    private static void sentKey() {
        assertThat(List.of(String.valueOf(OWN.last().headers().get("authorization")),String.valueOf(OWN.last().headers().get("x-api-key")))).containsAnyOf("Bearer "+KEY,KEY);
    }

    @Test void theConsentFollowsTheCompaniesWhenTheKeyComesAndGoes() throws Exception {
        // OpenAI was already shown as the fallback: the own key there asks nothing new, and neither does removing it.
        var known=register("conhecida");grant(known,"anthropic","openai");
        String cursor=pullCursor(known);
        saved(known,"openai","gpt-5-mini",KEY);
        assertThat(status(known).path("aiConsentProvider").asString()).isEqualTo("anthropic");
        var removed=valid("AiCredentialState",call("DELETE","ai/credential",known.token(),null,200));
        assertThat(removed.path("credential").isNull()).isTrue();
        var back=status(known);
        assertThat(back.at("/provider/id").asString()).isEqualTo("anthropic");assertThat(back.at("/quota/limit").asInt()).isOne();
        assertThat(back.path("aiConsentProvider").asString()).isEqualTo("anthropic");assertThat(pull(known,cursor)).isEmpty();
        call("DELETE","ai/credential",known.token(),null,200);
        // Consent given only to the own provider does not cover the server's two when the key leaves.
        var fresh=register("nova");
        saved(fresh,"openrouter","openai/gpt-5-mini",KEY);grant(fresh,"openrouter",null);
        call("DELETE","ai/credential",fresh.token(),null,200);
        assertThat(row("select to_jsonb(ai_consent_at is null) from users where id=?::uuid",fresh.id()).asBoolean()).isTrue();
        assertThat(error(interpret(fresh,Json.id(),request("oi")))).isEqualTo("ai_consent_required");
        assertThat(SERVER.received).isEmpty();
    }

    @Test void oneAccountNeverSeesUsesOrRemovesTheKeyOfAnother() throws Exception {
        var account=register("dona");var intruder=register("vizinha");
        saved(account,"openrouter","openai/gpt-5-mini",KEY);
        assertThat(state(intruder).path("credential").isNull()).isTrue();
        assertThat(status(intruder).at("/provider/id").asString()).isEqualTo("anthropic");
        int calls=OWN.received.size();
        refused(send("POST","ai/credential/models",intruder.token(),body("openrouter",null,null),Map.of()),409,"ai_key_required");
        refused(send("PUT","ai/credential",intruder.token(),body("openrouter","openai/gpt-5-mini",null),Map.of()),409,"ai_key_required");
        assertThat(OWN.received).hasSize(calls);
        grant(intruder,"anthropic","openai");SERVER.reply("anthropic/single-call");
        interpreted(intruder,Json.id(),request("conclui o mercado"));
        assertThat(OWN.received).hasSize(calls);
        call("DELETE","ai/credential",intruder.token(),null,200);
        assertThat(stored(account)).isOne();
        assertThat(send("GET","ai/credential",null,null,Map.of()).statusCode()).isEqualTo(401);
        try(var connection=DriverManager.getConnection(POSTGRES.getJdbcUrl(),"ritmo_domain","test-domain");var statement=connection.createStatement()) {
            connection.setAutoCommit(false);
            try(var setting=connection.prepareStatement("select set_config('app.user_id',?,true)")) {setting.setString(1,intruder.id());setting.execute();}
            try(var rows=statement.executeQuery("select count(*) from ai_provider_credentials")) {rows.next();assertThat(rows.getInt(1)).isZero();}
            assertThat(statement.executeUpdate("update ai_provider_credentials set model='x'")).isZero();
            assertThat(statement.executeUpdate("delete from ai_provider_credentials")).isZero();
            connection.rollback();
        }
        // A ciphertext copied to another account does not open there: said plainly, never sent to a provider.
        execute("""
            insert into ai_provider_credentials(user_id,provider,model,key_ciphertext,key_last4,created_at,updated_at)
            select ?::uuid,provider,model,key_ciphertext,key_last4,now(),now() from ai_provider_credentials where user_id=?::uuid
            """,intruder.id(),account.id());
        assertThat(status(intruder).path("available").asBoolean()).isFalse();
        grant(intruder,"openrouter",null);
        refused(interpret(intruder,Json.id(),request("oi")),503,"ai_key_unavailable");
        assertThat(OWN.received).hasSize(calls);
    }

    @Test void aKeySealedByAnOldKeyIdStillWorksAndIsSealedAgain() throws Exception {
        var account=register("rotacao");
        byte[] old=new SecretCipher("ai_credential","k1:"+sealing(1)).seal(account.id(),KEY);
        execute("""
            insert into ai_provider_credentials(user_id,provider,model,key_ciphertext,key_last4,created_at,updated_at)
            values(?::uuid,'openrouter','openai/gpt-5-mini',decode(?,'hex'),'9xYz',now(),now())
            """,account.id(),HexFormat.of().formatHex(old));
        grant(account,"openrouter",null);
        OWN.reply("openai/single-call");interpreted(account,Json.id(),request("conclui o mercado"));
        assertThat(OWN.last().headers().get("authorization")).isEqualTo("Bearer "+KEY);
        var sealed=HexFormat.of().parseHex(row("select to_jsonb(encode(key_ciphertext,'hex')) from ai_provider_credentials where user_id=?::uuid",account.id()).asString());
        assertThat(new SecretCipher("ai_credential","k2:"+sealing(2)).open(account.id(),sealed).secret()).isEqualTo(KEY);
        // The first use after a rotation may also be a change of model with the key already stored.
        execute("update ai_provider_credentials set key_ciphertext=decode(?,'hex') where user_id=?::uuid",HexFormat.of().formatHex(old),account.id());
        OWN.reply("openai/check-call");
        var changed=call("PUT","ai/credential",account.token(),"{\"provider\":\"openrouter\",\"model\":\"openai/gpt-5\"}",200);
        assertThat(changed.path("credential").path("model").asString()).isEqualTo("openai/gpt-5");
    }

    @Test void deletingTheAccountErasesTheKeyAtOnce() throws Exception {
        var account=register("exclui");var other=register("exclui-outra");
        saved(account,"openrouter","openai/gpt-5-mini",KEY);saved(other,"openrouter","openai/gpt-5-mini",KEY);
        assertThat(send("POST","account/delete",account.token(),"{\"password\":\"fixture-password\",\"confirmation\":\"EXCLUIR\"}",Map.of()).statusCode()).isEqualTo(204);
        assertThat(row("select to_jsonb(purged_at is null) from users where id=?::uuid",account.id()).asBoolean()).isTrue();
        assertThat(stored(account)).isZero();assertThat(stored(other)).isOne();
    }
}
