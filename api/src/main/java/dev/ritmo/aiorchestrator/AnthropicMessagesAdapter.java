package dev.ritmo.aiorchestrator;

import com.anthropic.client.AnthropicClient;
import com.anthropic.client.okhttp.AnthropicOkHttpClient;
import com.anthropic.core.JsonValue;
import com.anthropic.core.RequestOptions;
import com.anthropic.errors.AnthropicException;
import com.anthropic.errors.AnthropicInvalidDataException;
import com.anthropic.errors.AnthropicIoException;
import com.anthropic.errors.AnthropicServiceException;
import com.anthropic.errors.BadRequestException;
import com.anthropic.errors.GatewayTimeoutException;
import com.anthropic.errors.NotFoundException;
import com.anthropic.errors.PermissionDeniedException;
import com.anthropic.errors.RateLimitException;
import com.anthropic.errors.RequestTimeoutException;
import com.anthropic.errors.UnauthorizedException;
import com.anthropic.models.messages.Message;
import com.anthropic.models.messages.MessageCreateParams;
import com.anthropic.models.messages.OutputConfig;
import com.anthropic.models.messages.StopReason;
import com.anthropic.models.messages.Tool;
import com.anthropic.models.messages.ToolChoiceAuto;
import dev.ritmo.shared.Json;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import tools.jackson.databind.JsonNode;

/**
 * Protocol anthropic-messages (ADR-023) over the official Java SDK. Claude Opus 5.5 always thinks: no thinking parameter
 * is sent (disabled or budget_tokens are a 400), depth goes in output_config.effort. Forced tool_choice (any/tool) is a
 * 400 on it, so the choice is auto with strict tools, and the prompt asks for tool calls only. No assistant prefill.
 * A refusal is a typed error; the beta server-side fallback is not used (see the issue 02 result).
 */
final class AnthropicMessagesAdapter implements AssistantModelPort {
    private final AnthropicClient client;private final String model;private final String effort;private final long maxTokens;private final boolean strict;

    AnthropicMessagesAdapter(String baseUrl,String apiKey,String model,String effort,long maxTokens,boolean strict) {
        // No SDK retries: one attempt within the 8 s budget (Q163); the assistant does its own single repair.
        client=AnthropicOkHttpClient.builder().apiKey(apiKey).baseUrl(baseUrl).maxRetries(0).timeout(Duration.ofSeconds(8)).build();
        this.model=model;this.effort=effort;this.maxTokens=maxTokens;this.strict=strict;
    }

    private Tool tool(ToolSpec spec) {
        var schema=spec.schema();
        var properties=Tool.InputSchema.Properties.builder();
        schema.path("properties").properties().forEach(e->properties.putAdditionalProperty(e.getKey(),JsonValue.from(plain(e.getValue()))));
        var required=new ArrayList<String>();schema.path("required").forEach(r->required.add(r.asString()));
        var input=Tool.InputSchema.builder().properties(properties.build()).required(required)
            .putAdditionalProperty("additionalProperties",JsonValue.from(false)).build();
        return Tool.builder().name(spec.name()).description(spec.description()).inputSchema(input).strict(strict).build();
    }
    static Object plain(JsonNode node) {return Json.MAPPER.treeToValue(node,Object.class);}

    @Override public void close() {client.close();}
    @Override public Result call(Request request) {
        var params=MessageCreateParams.builder().model(model).maxTokens(maxTokens).system(request.system())
            .addUserMessage(request.user()).toolChoice(ToolChoiceAuto.builder().build());
        if(effort!=null) params.outputConfig(OutputConfig.builder().effort(OutputConfig.Effort.of(effort)).build());
        request.tools().forEach(spec->params.addTool(tool(spec)));
        long started=System.nanoTime();
        Message message;
        try {
            message=client.messages().create(params.build(),RequestOptions.builder().timeout(request.timeout()).build());
        } catch(RuntimeException failure) {
            throw new Failure(kind(failure,elapsed(started)>=request.timeout().toMillis()));
        }
        var usage=new Usage(message.usage().inputTokens(),message.usage().outputTokens(),elapsed(started));
        var stop=message.stopReason().orElse(null);
        if(StopReason.REFUSAL.equals(stop)) throw new Failure(FailureKind.REFUSED,usage);
        if(StopReason.MAX_TOKENS.equals(stop)) throw new Failure(FailureKind.INVALID_OUTPUT,usage);
        var calls=new ArrayList<ToolCall>();
        for(var block:message.content()) block.toolUse().ifPresent(use->calls.add(new ToolCall(use.name(),arguments(use._input()))));
        return new Result(calls,usage);
    }
    private static String arguments(JsonValue input) {
        try {return Json.MAPPER.writeValueAsString(input.convert(Object.class));}
        catch(RuntimeException unreadable) {return "";}
    }
    static long elapsed(long started) {return (System.nanoTime()-started)/1_000_000;}

    /** Most specific first (spec/05 §6): each provider failure becomes one kind of the normalized contract. */
    static FailureKind kind(RuntimeException failure,boolean outOfTime) {
        try {throw failure;}
        catch(UnauthorizedException|PermissionDeniedException e) {return FailureKind.INVALID_KEY;}
        catch(RateLimitException e) {return FailureKind.PROVIDER_QUOTA;}
        // An account without credit is a 400 here, told apart only by its text (which stays in this method).
        catch(BadRequestException e) {return e.apiMessage().filter(text->text.contains("credit balance")).isPresent()?FailureKind.PROVIDER_QUOTA:FailureKind.MODEL_UNSUPPORTED;}
        catch(NotFoundException e) {return FailureKind.MODEL_UNSUPPORTED;}
        catch(RequestTimeoutException|GatewayTimeoutException e) {return FailureKind.TIMEOUT;}
        catch(AnthropicServiceException e) {return e.statusCode()==402?FailureKind.PROVIDER_QUOTA:FailureKind.UNAVAILABLE;}
        catch(AnthropicIoException e) {return outOfTime||timedOut(e)?FailureKind.TIMEOUT:FailureKind.UNAVAILABLE;}
        catch(AnthropicInvalidDataException e) {return FailureKind.INVALID_OUTPUT;}
        catch(AnthropicException e) {return outOfTime?FailureKind.TIMEOUT:FailureKind.UNAVAILABLE;}
        catch(RuntimeException e) {return outOfTime?FailureKind.TIMEOUT:FailureKind.UNAVAILABLE;}
    }
    static boolean timedOut(Throwable failure) {
        for(Throwable cause=failure;cause!=null;cause=cause.getCause()) if(cause instanceof java.io.InterruptedIOException) return true;
        return false;
    }
}
