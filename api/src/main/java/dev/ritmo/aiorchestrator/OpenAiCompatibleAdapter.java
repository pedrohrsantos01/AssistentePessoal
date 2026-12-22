package dev.ritmo.aiorchestrator;

import com.openai.client.OpenAIClient;
import com.openai.client.okhttp.OpenAIOkHttpClient;
import com.openai.core.JsonValue;
import com.openai.core.RequestOptions;
import com.openai.errors.BadRequestException;
import com.openai.errors.NotFoundException;
import com.openai.errors.OpenAIException;
import com.openai.errors.OpenAIInvalidDataException;
import com.openai.errors.OpenAIIoException;
import com.openai.errors.OpenAIServiceException;
import com.openai.errors.PermissionDeniedException;
import com.openai.errors.RateLimitException;
import com.openai.errors.UnauthorizedException;
import com.openai.errors.UnprocessableEntityException;
import com.openai.models.FunctionDefinition;
import com.openai.models.FunctionParameters;
import com.openai.models.ReasoningEffort;
import com.openai.models.chat.completions.ChatCompletion;
import com.openai.models.chat.completions.ChatCompletionCreateParams;
import com.openai.models.chat.completions.ChatCompletionToolChoiceOption;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Map;

/**
 * Protocol openai-compatible (ADR-023) over the official OpenAI Java SDK with a configurable base URL: OpenAI, DeepSeek and
 * OpenRouter. Tool choice is auto, because "required" reaches Claude through OpenRouter as a forced choice it refuses;
 * the prompt asks for tool calls only. Schemas go non-strict (OpenAI strict mode demands every property required) and
 * every argument is validated by the assistant anyway. Provider details (OpenRouter's data_collection) come from the preset.
 */
final class OpenAiCompatibleAdapter implements AssistantModelPort {
    private final OpenAIClient client;private final ProviderPreset preset;private final String model;private final String effort;private final long maxTokens;

    OpenAiCompatibleAdapter(ProviderPreset preset,String baseUrl,String apiKey,String model,String effort,long maxTokens) {
        client=OpenAIOkHttpClient.builder().apiKey(apiKey).baseUrl(baseUrl).maxRetries(0).timeout(Duration.ofSeconds(8)).build();
        this.preset=preset;this.model=model;this.effort=effort;this.maxTokens=maxTokens;
    }

    @Override public void close() {client.close();}
    @Override public Result call(Request request) {
        var params=ChatCompletionCreateParams.builder().model(model).addSystemMessage(request.system()).addUserMessage(request.user())
            .toolChoice(ChatCompletionToolChoiceOption.Auto.AUTO);
        if(preset.maxTokensField().equals("max_completion_tokens")) params.maxCompletionTokens(maxTokens);
        else params.putAdditionalBodyProperty("max_tokens",JsonValue.from(maxTokens));
        if(effort!=null) {
            // OpenRouter normalizes reasoning across the providers it routes to; OpenAI takes reasoning_effort.
            if(preset.id().equals("openrouter")) params.putAdditionalBodyProperty("reasoning",JsonValue.from(Map.of("effort",effort)));
            else params.reasoningEffort(ReasoningEffort.of(effort));
        }
        preset.extraBody().forEach((key,value)->params.putAdditionalBodyProperty(key,JsonValue.from(value)));
        for(var spec:request.tools()) {
            var parameters=FunctionParameters.builder();
            spec.schema().properties().forEach(e->parameters.putAdditionalProperty(e.getKey(),JsonValue.from(AnthropicMessagesAdapter.plain(e.getValue()))));
            params.addFunctionTool(FunctionDefinition.builder().name(spec.name()).description(spec.description()).parameters(parameters.build()).build());
        }
        long started=System.nanoTime();
        ChatCompletion completion;
        try {
            completion=client.chat().completions().create(params.build(),RequestOptions.builder().timeout(request.timeout()).build());
        } catch(RuntimeException failure) {
            throw new Failure(kind(failure,AnthropicMessagesAdapter.elapsed(started)>=request.timeout().toMillis()));
        }
        var usage=completion.usage().map(u->new Usage(u.promptTokens().orElse(0L),u.completionTokens().orElse(0L),AnthropicMessagesAdapter.elapsed(started)))
            .orElse(new Usage(0,0,AnthropicMessagesAdapter.elapsed(started)));
        var choice=completion.choices().flatMap(list->list.stream().findFirst()).orElseThrow(()->new Failure(FailureKind.INVALID_OUTPUT,usage));
        var finish=choice.finishReason().orElse(null);
        var message=choice.message().orElseThrow(()->new Failure(FailureKind.INVALID_OUTPUT,usage));
        if(ChatCompletion.Choice.FinishReason.CONTENT_FILTER.equals(finish)||message.refusal().filter(text->!text.isBlank()).isPresent())
            throw new Failure(FailureKind.REFUSED,usage);
        if(ChatCompletion.Choice.FinishReason.LENGTH.equals(finish)) throw new Failure(FailureKind.INVALID_OUTPUT,usage);
        var calls=new ArrayList<ToolCall>();
        for(var call:message.toolCalls().orElse(java.util.List.of()))
            call.function().flatMap(f->f.function()).ifPresent(f->calls.add(new ToolCall(f.name().orElse(""),f.arguments().orElse(""))));
        return new Result(calls,usage);
    }

    static FailureKind kind(RuntimeException failure,boolean outOfTime) {
        try {throw failure;}
        catch(UnauthorizedException|PermissionDeniedException e) {return FailureKind.INVALID_KEY;}
        catch(RateLimitException e) {return FailureKind.PROVIDER_QUOTA;}
        catch(NotFoundException|BadRequestException|UnprocessableEntityException e) {return FailureKind.MODEL_UNSUPPORTED;}
        catch(OpenAIServiceException e) {
            // 402 is no credit at OpenRouter and DeepSeek; OpenAI answers 429 for it.
            if(e.statusCode()==402) return FailureKind.PROVIDER_QUOTA;
            return e.statusCode()==408||e.statusCode()==504?FailureKind.TIMEOUT:FailureKind.UNAVAILABLE;
        }
        catch(OpenAIIoException e) {return outOfTime||AnthropicMessagesAdapter.timedOut(e)?FailureKind.TIMEOUT:FailureKind.UNAVAILABLE;}
        catch(OpenAIInvalidDataException e) {return FailureKind.INVALID_OUTPUT;}
        catch(OpenAIException e) {return outOfTime?FailureKind.TIMEOUT:FailureKind.UNAVAILABLE;}
        catch(RuntimeException e) {return outOfTime?FailureKind.TIMEOUT:FailureKind.UNAVAILABLE;}
    }
}
