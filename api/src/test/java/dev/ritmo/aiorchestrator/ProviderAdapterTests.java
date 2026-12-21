package dev.ritmo.aiorchestrator;

import dev.ritmo.aiorchestrator.AssistantModelPort.Failure;
import dev.ritmo.aiorchestrator.AssistantModelPort.FailureKind;
import dev.ritmo.aiorchestrator.AssistantModelPort.Request;
import dev.ritmo.shared.Json;
import java.time.Duration;
import java.util.List;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.catchThrowableOfType;

/**
 * REQ-IA-001a/001c, REQ-IA-022 (ADR-023): both adapters against recorded fixtures of their protocol on a local server.
 * The normalized contract is the same whatever the provider: tool calls with raw JSON arguments, usage, typed errors.
 */
class ProviderAdapterTests {
    static final String KEY="sk-fixture-key-never-logged";
    private final FixtureProvider provider=new FixtureProvider();
    private final AssistantPrompt prompt=new AssistantPrompt();
    @AfterEach void stop() {provider.close();}

    private Request request(Duration timeout) {return new Request(prompt.system,"<pedido>{\"text\":\"oi\"}</pedido>",prompt.tools,timeout);}
    private Request request() {return request(Duration.ofSeconds(8));}
    private AssistantModelPort anthropic() {return new AnthropicMessagesAdapter(provider.origin(),KEY,"claude-opus-5-5","low",4096,true);}
    private AssistantModelPort compatible(String preset,String model,String effort) {
        return new OpenAiCompatibleAdapter(ProviderPreset.of(preset).orElseThrow(),provider.origin()+"/v1",KEY,model,effort,4096);
    }
    private Failure failure(AssistantModelPort port,Request request) {
        var failure=catchThrowableOfType(Failure.class,()->port.call(request));
        assertThat(failure).isNotNull();
        // The message is the kind only: never the provider's text, never the key.
        assertThat(failure.getMessage()).isEqualTo(failure.kind.name()).doesNotContain(KEY);
        return failure;
    }

    // ---------------------------------------------------------------- anthropic-messages

    @Test void anthropicNormalizesSeveralToolCallsAndSendsTheConfirmedRequestShape() {
        provider.reply("anthropic/tool-calls");
        var result=anthropic().call(request());
        assertThat(result.calls()).extracting(AssistantModelPort.ToolCall::name).containsExactly("create_task","log_habit");
        assertThat(Json.read(result.calls().get(0).arguments())).isEqualTo(Json.read("{\"title\":\"Comprar pão\",\"dueDate\":\"2026-12-21\",\"dueTime\":\"15:00\"}"));
        assertThat(Json.read(result.calls().get(1).arguments()).path("amount").asString()).isEqualTo("2.000");
        assertThat(result.usage().tokensIn()).isEqualTo(1834);assertThat(result.usage().tokensOut()).isEqualTo(142);
        assertThat(result.usage().latencyMs()).isNotNegative();

        var sent=provider.last();
        assertThat(sent.path()).isEqualTo("/v1/messages");
        // The SDK's own credential header (Authorization: Bearer in anthropic-java 3.25; X-Api-Key in older versions).
        assertThat(List.of(String.valueOf(sent.headers().get("authorization")),String.valueOf(sent.headers().get("x-api-key")))).containsAnyOf("Bearer "+KEY,KEY);
        assertThat(sent.headers().get("anthropic-version")).isNotBlank();
        var body=sent.body();
        assertThat(body.path("model").asString()).isEqualTo("claude-opus-5-5");
        // Opus 5.5 always thinks: no thinking parameter; depth by effort; forced tool choice is a 400, so auto.
        assertThat(body.has("thinking")).isFalse();
        assertThat(body.at("/output_config/effort").asString()).isEqualTo("low");
        assertThat(body.at("/tool_choice/type").asString()).isEqualTo("auto");
        assertThat(body.has("temperature")).isFalse();
        // No prefill: one user message, the system prompt apart.
        assertThat(body.path("messages").size()).isOne();assertThat(body.at("/messages/0/role").asString()).isEqualTo("user");
        assertThat(body.path("system").asString()).contains("<contexto>");
        assertThat(body.path("tools").size()).isEqualTo(8);
        for(var tool:body.path("tools")) {
            assertThat(tool.path("strict").asBoolean()).as(tool.path("name").asString()).isTrue();
            assertThat(tool.at("/input_schema/additionalProperties").asBoolean(true)).isFalse();
            assertThat(tool.at("/input_schema/type").asString()).isEqualTo("object");
        }
    }
    @Test void anthropicClarifyIsAToolCallLikeAnyOther() {
        provider.reply("anthropic/clarify");
        var result=anthropic().call(request());
        assertThat(result.calls()).hasSize(1);
        var args=Json.read(result.calls().getFirst().arguments());
        assertThat(result.calls().getFirst().name()).isEqualTo("clarify");
        assertThat(args.path("reason").asString()).isEqualTo("ambiguous");
        assertThat(args.at("/candidates/0/arguments").asString()).isEqualTo("{\"title\":\"Ligar para a Ana\"}");
    }
    @Test void anthropicPassesArgumentsOutsideTheSchemaThroughForTheAssistantToJudge() {
        provider.reply("anthropic/invalid-arguments");
        var call=anthropic().call(request()).calls().getFirst();
        assertThat(Json.read(call.arguments()).path("titulo").asString()).isEqualTo("Comprar pão");
    }
    @Test void anthropicRefusalAndTruncationAreTypedErrorsWithTheirUsage() {
        provider.reply("anthropic/refusal").reply("anthropic/max-tokens");
        var refused=failure(anthropic(),request());
        assertThat(refused.kind).isEqualTo(FailureKind.REFUSED);assertThat(refused.usage.tokensIn()).isEqualTo(1650);
        var truncated=failure(anthropic(),request());
        assertThat(truncated.kind).isEqualTo(FailureKind.INVALID_OUTPUT);assertThat(truncated.usage.tokensOut()).isEqualTo(4096);
    }
    @ParameterizedTest @CsvSource({"401,error-401,INVALID_KEY","429,error-429,PROVIDER_QUOTA","404,error-404,MODEL_UNSUPPORTED",
        "500,error-500,UNAVAILABLE","529,error-529,UNAVAILABLE"})
    void anthropicHttpErrorsBecomeTheMostSpecificKind(int status,String fixture,FailureKind kind) {
        provider.reply(status,"anthropic/"+fixture);
        assertThat(failure(anthropic(),request()).kind).isEqualTo(kind);
        // One attempt only: the SDK's own retries are off (the 8 s budget allows a single repair, made by the assistant).
        assertThat(provider.received).hasSize(1);
    }
    @Test void anthropicPastTheBudgetIsATimeout() {
        provider.reply(200,"anthropic/tool-calls",3000);
        long started=System.nanoTime();
        assertThat(failure(anthropic(),request(Duration.ofMillis(600))).kind).isEqualTo(FailureKind.TIMEOUT);
        assertThat(Duration.ofNanos(System.nanoTime()-started)).isLessThan(Duration.ofMillis(2500));
    }
    @Test void anthropicUnreachableProviderIsUnavailable() {
        var port=new AnthropicMessagesAdapter("http://127.0.0.1:9",KEY,"claude-opus-5-5","low",4096,true);
        assertThat(failure(port,request(Duration.ofSeconds(2))).kind).isIn(FailureKind.UNAVAILABLE,FailureKind.TIMEOUT);
    }

    // ---------------------------------------------------------------- openai-compatible

    @Test void openAiNormalizesSeveralToolCallsAndSendsItsOwnFields() {
        provider.reply("openai/tool-calls");
        var result=compatible("openai","gpt-5-mini","low").call(request());
        assertThat(result.calls()).extracting(AssistantModelPort.ToolCall::name).containsExactly("create_task","log_habit");
        assertThat(Json.read(result.calls().get(0).arguments()).path("title").asString()).isEqualTo("Comprar pão");
        assertThat(result.usage().tokensIn()).isEqualTo(1400);assertThat(result.usage().tokensOut()).isEqualTo(60);
        var sent=provider.last();
        assertThat(sent.path()).isEqualTo("/v1/chat/completions");
        assertThat(sent.headers().get("authorization")).isEqualTo("Bearer "+KEY);
        var body=sent.body();
        assertThat(body.path("model").asString()).isEqualTo("gpt-5-mini");
        assertThat(body.path("tool_choice").asString()).isEqualTo("auto");
        assertThat(body.path("max_completion_tokens").asInt()).isEqualTo(4096);assertThat(body.has("max_tokens")).isFalse();
        assertThat(body.path("reasoning_effort").asString()).isEqualTo("low");
        assertThat(body.at("/messages/0/role").asString()).isEqualTo("system");assertThat(body.at("/messages/1/role").asString()).isEqualTo("user");
        assertThat(body.path("messages").size()).isEqualTo(2);
        assertThat(body.path("tools").size()).isEqualTo(8);
        assertThat(body.at("/tools/0/type").asString()).isEqualTo("function");
        assertThat(body.at("/tools/0/function/parameters/type").asString()).isEqualTo("object");
        assertThat(body.has("provider")).isFalse();
    }
    @Test void openRouterDeniesDataCollectionAndNormalizesReasoning() {
        provider.reply("openai/single-call");
        var result=compatible("openrouter","anthropic/claude-opus-5-5","low").call(request());
        assertThat(result.calls().getFirst().name()).isEqualTo("complete_task");
        var body=provider.last().body();
        assertThat(body.path("model").asString()).isEqualTo("anthropic/claude-opus-5-5");
        assertThat(body.at("/provider/data_collection").asString()).isEqualTo("deny");
        assertThat(body.at("/reasoning/effort").asString()).isEqualTo("low");
        assertThat(body.has("reasoning_effort")).isFalse();
        assertThat(body.path("max_tokens").asInt()).isEqualTo(4096);assertThat(body.has("max_completion_tokens")).isFalse();
    }
    @Test void deepSeekGetsNoReasoningFieldAndTheClassicTokenLimit() {
        provider.reply("openai/single-call");
        compatible("deepseek","deepseek-chat",null).call(request());
        var body=provider.last().body();
        assertThat(provider.last().path()).isEqualTo("/v1/chat/completions");
        assertThat(body.has("reasoning_effort")).isFalse();assertThat(body.has("reasoning")).isFalse();assertThat(body.has("provider")).isFalse();
        assertThat(body.path("max_tokens").asInt()).isEqualTo(4096);
    }
    @Test void openAiClarifyAndInvalidJsonArrivesRaw() {
        provider.reply("openai/clarify").reply("openai/invalid-json");
        var port=compatible("openai","gpt-5-mini","low");
        var clarify=port.call(request()).calls().getFirst();
        assertThat(clarify.name()).isEqualTo("clarify");
        assertThat(Json.read(clarify.arguments()).path("reason").asString()).isEqualTo("out_of_scope");
        // Invalid JSON is not the adapter's to judge: the assistant asks for one repair.
        assertThat(port.call(request()).calls().getFirst().arguments()).isEqualTo("{\"title\": \"Comprar p");
    }
    @Test void openAiRefusalContentFilterAndLengthAreTypedErrors() {
        provider.reply("openai/refusal").reply("openai/content-filter").reply("openai/length");
        var port=compatible("openai","gpt-5-mini","low");
        assertThat(failure(port,request()).kind).isEqualTo(FailureKind.REFUSED);
        assertThat(failure(port,request()).kind).isEqualTo(FailureKind.REFUSED);
        var truncated=failure(port,request());
        assertThat(truncated.kind).isEqualTo(FailureKind.INVALID_OUTPUT);assertThat(truncated.usage.tokensOut()).isEqualTo(4096);
    }
    @ParameterizedTest @CsvSource({"401,error-401,INVALID_KEY","429,error-429,PROVIDER_QUOTA","404,error-404,MODEL_UNSUPPORTED",
        "500,error-500,UNAVAILABLE","503,error-500,UNAVAILABLE"})
    void openAiHttpErrorsBecomeTheMostSpecificKind(int status,String fixture,FailureKind kind) {
        provider.reply(status,"openai/"+fixture);
        assertThat(failure(compatible("openai","gpt-5-mini","low"),request()).kind).isEqualTo(kind);
        assertThat(provider.received).hasSize(1);
    }
    @Test void openAiPastTheBudgetIsATimeout() {
        provider.reply(200,"openai/tool-calls",3000);
        assertThat(failure(compatible("deepseek","deepseek-chat",null),request(Duration.ofMillis(600))).kind).isEqualTo(FailureKind.TIMEOUT);
    }

    // ---------------------------------------------------------------- credit and models (issue assistente/05)

    @Test void noCreditIsTheProvidersQuotaInBothProtocols() {
        provider.reply(400,"anthropic/error-400-credit").reply(402,"openai/error-402");
        assertThat(failure(anthropic(),request()).kind).isEqualTo(FailureKind.PROVIDER_QUOTA);
        assertThat(failure(compatible("openrouter","openai/gpt-5-mini","low"),request()).kind).isEqualTo(FailureKind.PROVIDER_QUOTA);
    }
    @Test void theModelListComesFromTheProviderAndDropsTheOnesDeclaredWithoutTools() {
        var catalog=new ModelCatalog();var budget=Duration.ofSeconds(4);
        provider.reply("openai/models-openrouter").reply("openai/models").reply("anthropic/models");
        assertThat(catalog.list(ProviderPreset.of("openrouter").orElseThrow(),provider.origin()+"/v1",KEY,budget)).containsExactly(
            new ModelCatalog.Model("anthropic/claude-opus-5-5","Anthropic: Claude Opus 5.5"),new ModelCatalog.Model("openai/gpt-5-mini","OpenAI: GPT-5 Mini"));
        assertThat(provider.last().path()).isEqualTo("/v1/models");assertThat(provider.last().headers().get("authorization")).isEqualTo("Bearer "+KEY);
        // OpenAI declares nothing about tools: every model stays, and the test at saving decides.
        assertThat(catalog.list(ProviderPreset.of("openai").orElseThrow(),provider.origin()+"/v1",KEY,budget)).extracting(ModelCatalog.Model::label).containsExactly("gpt-5-mini","gpt-4o-mini");
        assertThat(catalog.list(ProviderPreset.of("anthropic").orElseThrow(),provider.origin(),KEY,budget)).extracting(ModelCatalog.Model::label).containsExactly("Claude Opus 5.5","Claude Haiku 5.5");
        assertThat(provider.last().path()).isEqualTo("/v1/models");assertThat(provider.last().headers().get("x-api-key")).isEqualTo(KEY);
        assertThat(provider.last().headers()).containsKey("anthropic-version").doesNotContainKey("authorization");
    }
    @Test void theModelListFailuresAreTypedAndNeverFollowARedirect() {
        var catalog=new ModelCatalog();var openai=ProviderPreset.of("openai").orElseThrow();
        provider.reply(401,"openai/error-401").reply(402,"openai/error-402").reply(500,"openai/error-500").reply(302,"openai/models").reply(200,"openai/models",3000);
        for(var kind:java.util.List.of(FailureKind.INVALID_KEY,FailureKind.PROVIDER_QUOTA,FailureKind.UNAVAILABLE,FailureKind.UNAVAILABLE,FailureKind.TIMEOUT))
            assertThatThrownBy(()->catalog.list(openai,provider.origin()+"/v1",KEY,Duration.ofMillis(600))).isInstanceOfSatisfying(AssistantModelPort.Failure.class,failure->assertThat(failure.kind).isEqualTo(kind));
        assertThat(provider.received).hasSize(5);
    }

    // ---------------------------------------------------------------- presets

    @Test void presetsCarryProtocolCountryAndDefaults() {
        assertThat(ProviderPreset.ALL).extracting(ProviderPreset::id).containsExactly("anthropic","openai","deepseek","openrouter");
        var deepseek=ProviderPreset.of("deepseek").orElseThrow();
        // REQ-IA-021: processing outside Brazil, in China; the app warns from this country.
        assertThat(deepseek.country()).isEqualTo("CN");assertThat(deepseek.protocol()).isEqualTo(ProviderPreset.Protocol.OPENAI_COMPATIBLE);
        var anthropic=ProviderPreset.of("anthropic").orElseThrow();
        assertThat(anthropic.defaultModel()).isEqualTo("claude-opus-5-5");assertThat(anthropic.effort()).isEqualTo("low");
        assertThat(anthropic.protocol()).isEqualTo(ProviderPreset.Protocol.ANTHROPIC_MESSAGES);
        assertThat(ProviderPreset.of("openrouter").orElseThrow().defaultModel()).isEqualTo("anthropic/claude-opus-5-5");
        assertThat(ProviderPreset.of("gemini")).isEmpty();
    }
}
