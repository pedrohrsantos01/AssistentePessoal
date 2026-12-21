package dev.ritmo.aiorchestrator;

import static dev.ritmo.aiorchestrator.AssistantFixtures.request;
import static org.assertj.core.api.Assertions.assertThat;

import dev.ritmo.shared.Contract;
import dev.ritmo.shared.Json;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.testcontainers.postgresql.PostgreSQLContainer;

/**
 * Issue assistente/02: without RITMO_AI_API_KEY the API starts and serves everything else; the assistant says it is
 * unavailable and /ai/interpret answers 503 ai_unavailable. The effective provider (here DeepSeek, processed in China,
 * REQ-IA-021) is still shown, and consent still works.
 */
@SpringBootTest(webEnvironment=SpringBootTest.WebEnvironment.RANDOM_PORT,properties={"ritmo.ai.provider=deepseek","ritmo.ai.api-key="})
class AssistantUnavailableTests {
    static final PostgreSQLContainer POSTGRES=new PostgreSQLContainer("postgres@sha256:5a5a84b19854a9ffaa54082c166ff4ec27473a361e496e5ea167f298f2da9722");
    static {
        POSTGRES.start();
        try(var connection=DriverManager.getConnection(POSTGRES.getJdbcUrl(),POSTGRES.getUsername(),POSTGRES.getPassword());var statement=connection.createStatement()) {
            statement.execute("CREATE ROLE ritmo_domain LOGIN PASSWORD 'test-domain'; CREATE ROLE ritmo_identity LOGIN PASSWORD 'test-identity';");
        } catch(SQLException e) {throw new ExceptionInInitializerError(e);}
    }
    @DynamicPropertySource static void properties(DynamicPropertyRegistry properties) {
        properties.add("server.address",()->"127.0.0.1");
        properties.add("ritmo.sync-retention.enabled",()->false);
        for(String scope:List.of("api-ip","account","login","register","reset-request","reset-confirm","refresh","revoke"))
            properties.add("ritmo.rate-limits."+scope+".capacity",()->1000000);
        properties.add("ritmo.rate-limits.assistant.capacity",()->4);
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
    private final Contract contract;
    AssistantUnavailableTests() throws java.io.IOException {contract=new Contract();}

    private HttpResponse<String> send(String method,String path,String token,String body,Map<String,String> headers) throws Exception {
        var request=HttpRequest.newBuilder(URI.create("http://127.0.0.1:"+port+"/api/v1/"+path))
            .header("Content-Type","application/json").header("X-Ritmo-Protocol","m1.1").header("X-App-Version","0.1.0");
        if(token!=null) request.header("Authorization","Bearer "+token);
        headers.forEach(request::header);
        request.method(method,body==null?HttpRequest.BodyPublishers.noBody():HttpRequest.BodyPublishers.ofString(body));
        return HttpClient.newHttpClient().send(request.build(),HttpResponse.BodyHandlers.ofString());
    }

    @Test void withoutAKeyTheAssistantIsUnavailableAndEverythingElseWorks() throws Exception {
        var session=Json.read(send("POST","auth/register",null,Json.object().put("email","sem-chave"+Json.id()+"@example.test").put("password","fixture-password")
            .put("displayName","Pessoa").put("deviceId","01996300-0000-7000-8000-000000000002").toString(),Map.of("Idempotency-Key",Json.id())).body());
        String token=session.path("accessToken").asString();
        var status=Json.read(send("GET","ai/status",token,null,Map.of()).body());
        assertThat(contract.accepts("AiStatus",status)).as(status.toString()).isTrue();
        assertThat(status.path("available").asBoolean()).isFalse();
        assertThat(status.path("provider")).isEqualTo(Json.read("{\"id\":\"deepseek\",\"label\":\"DeepSeek\",\"country\":\"CN\"}"));
        var consent=send("PUT","me/consents",token,"{\"ai\":{\"granted\":true,\"provider\":\"deepseek\",\"fallback\":null}}",Map.of());
        assertThat(consent.statusCode()).isEqualTo(200);
        var refused=send("POST","ai/interpret",token,request("cria comprar pão").toString(),Map.of("Idempotency-Key",Json.id()));
        assertThat(refused.statusCode()).isEqualTo(503);
        assertThat(Json.read(refused.body()).at("/error/code").asString()).isEqualTo("ai_unavailable");
        // No quota spent on an assistant that cannot answer.
        assertThat(Json.read(send("GET","ai/status",token,null,Map.of()).body()).at("/quota/used").asInt()).isZero();
        assertThat(send("POST","sync/snapshots",token,"{}",Map.of("Idempotency-Key",Json.id())).statusCode()).isEqualTo(201);
    }

    /** REQ-IA-019 (Q183): without RITMO_AI_CREDENTIAL_KEY own keys are off, said plainly; a key saved before is never bypassed. */
    @Test void withoutTheSealingKeyOwnKeysAreOffAndTheAbuseLimitStillCounts() throws Exception {
        var session=Json.read(send("POST","auth/register",null,Json.object().put("email","sem-cifra"+Json.id()+"@example.test").put("password","fixture-password")
            .put("displayName","Pessoa").put("deviceId","01996300-0000-7000-8000-000000000002").toString(),Map.of("Idempotency-Key",Json.id())).body());
        String token=session.path("accessToken").asString();
        var state=Json.read(send("GET","ai/credential",token,null,Map.of()).body());
        assertThat(contract.accepts("AiCredentialState",state)).as(state.toString()).isTrue();
        assertThat(state.path("available").asBoolean()).isFalse();
        String key="sk-fixture-person-key-0000";
        for(var attempt:List.of(send("PUT","ai/credential",token,"{\"provider\":\"openai\",\"model\":\"gpt-5-mini\",\"key\":\""+key+"\"}",Map.of()),
            send("POST","ai/credential/models",token,"{\"provider\":\"openai\",\"key\":\""+key+"\"}",Map.of()))) {
            assertThat(attempt.statusCode()).isEqualTo(503);
            assertThat(Json.read(attempt.body()).at("/error/code").asString()).isEqualTo("ai_key_unavailable");
        }
        try(var connection=DriverManager.getConnection(POSTGRES.getJdbcUrl(),POSTGRES.getUsername(),POSTGRES.getPassword());var insert=connection.prepareStatement(
            "insert into ai_provider_credentials(user_id,provider,model,key_ciphertext,key_last4,created_at,updated_at) values(?::uuid,'openai','gpt-5-mini',decode(repeat('01',60),'hex'),'0000',now(),now())")) {
            insert.setString(1,session.path("accountId").asString());insert.execute();
        }
        var status=Json.read(send("GET","ai/status",token,null,Map.of()).body());
        assertThat(status.at("/provider/id").asString()).isEqualTo("openai");assertThat(status.path("available").asBoolean()).isFalse();assertThat(status.path("quota").isNull()).isTrue();
        assertThat(send("PUT","me/consents",token,"{\"ai\":{\"granted\":true,\"provider\":\"openai\",\"fallback\":null}}",Map.of()).statusCode()).isEqualTo(200);
        assertThat(Json.read(send("POST","ai/interpret",token,request("oi").toString(),Map.of("Idempotency-Key",Json.id())).body()).at("/error/code").asString()).isEqualTo("ai_key_unavailable");
        // Listing, testing and interpreting share the assistant's abuse limit (4 here): the fifth call waits.
        String list="{\"provider\":\"openai\",\"key\":\""+key+"\"}";
        assertThat(send("POST","ai/credential/models",token,list,Map.of()).statusCode()).isEqualTo(503);
        assertThat(send("POST","ai/credential/models",token,list,Map.of()).statusCode()).isEqualTo(429);
        // Removing always works.
        var removed=Json.read(send("DELETE","ai/credential",token,null,Map.of()).body());
        assertThat(removed.path("credential").isNull()).isTrue();
        assertThat(Json.read(send("GET","ai/status",token,null,Map.of()).body()).at("/provider/id").asString()).isEqualTo("deepseek");
    }
}
