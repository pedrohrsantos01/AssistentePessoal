package dev.ritmo.aiorchestrator;

import dev.ritmo.aiorchestrator.AssistantModelPort.Failure;
import dev.ritmo.aiorchestrator.AssistantModelPort.FailureKind;
import dev.ritmo.shared.Json;
import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;

/**
 * REQ-IA-020 (Q162): the provider's {@code GET /models}, the same small JSON in both protocols, so plain HTTP serves the four
 * presets. A provider that declares what each model accepts (OpenRouter's supported_parameters) loses the ones without tools;
 * for the others the test at saving decides. Redirects are not followed.
 */
@Component
class ModelCatalog {
    private static final int LIMIT=1000,LABEL=120;
    record Model(String id,String label) {}
    private final HttpClient http=HttpClient.newBuilder().followRedirects(HttpClient.Redirect.NEVER).connectTimeout(Duration.ofSeconds(5)).build();

    List<Model> list(ProviderPreset preset,String address,String key,Duration timeout) {
        var request=switch(preset.protocol()) {
            case ANTHROPIC_MESSAGES -> HttpRequest.newBuilder(URI.create(address+"/v1/models?limit="+LIMIT)).header("x-api-key",key).header("anthropic-version","2023-06-01");
            case OPENAI_COMPATIBLE -> HttpRequest.newBuilder(URI.create(address+"/models")).header("Authorization","Bearer "+key);
        };
        var answer=send(request.header("Accept","application/json").timeout(timeout).build(),timeout);
        switch(answer.statusCode()) {
            case 200 -> {}
            case 401,403 -> throw new Failure(FailureKind.INVALID_KEY);
            case 402,429 -> throw new Failure(FailureKind.PROVIDER_QUOTA);
            case 408,504 -> throw new Failure(FailureKind.TIMEOUT);
            default -> throw new Failure(FailureKind.UNAVAILABLE);
        }
        return models(answer.body());
    }
    private HttpResponse<String> send(HttpRequest request,Duration timeout) {
        // The request's own timeout stops at the headers; this one covers the body too.
        var pending=http.sendAsync(request,HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
        try {return pending.get(timeout.toMillis(),TimeUnit.MILLISECONDS);}
        catch(TimeoutException late) {pending.cancel(true);throw new Failure(FailureKind.TIMEOUT);}
        catch(InterruptedException stopped) {pending.cancel(true);Thread.currentThread().interrupt();throw new Failure(FailureKind.UNAVAILABLE);}
        catch(ExecutionException failed) {
            throw new Failure(failed.getCause() instanceof IOException io&&AnthropicMessagesAdapter.timedOut(io)||failed.getCause() instanceof java.net.http.HttpTimeoutException
                ?FailureKind.TIMEOUT:FailureKind.UNAVAILABLE);
        }
    }
    static List<Model> models(String body) {
        JsonNode data;
        try {data=Json.read(body).path("data");} catch(RuntimeException unreadable) {throw new Failure(FailureKind.UNAVAILABLE);}
        if(!data.isArray()) throw new Failure(FailureKind.UNAVAILABLE);
        var models=new ArrayList<Model>();
        for(var item:data) {
            if(models.size()==LIMIT) break;
            String id=item.path("id").asString("");
            if(!id.matches("[A-Za-z0-9._:/@-]{1,150}")||!tools(item.path("supported_parameters"))) continue;
            String label=item.path("display_name").asString(item.path("name").asString("")).strip();
            models.add(new Model(id,label.isEmpty()?clip(id):clip(label)));
        }
        return models;
    }
    private static boolean tools(JsonNode declared) {
        if(!declared.isArray()) return true;
        for(var parameter:declared) if(parameter.asString("").equals("tools")) return true;
        return false;
    }
    /** By code points, as the contract counts. */
    private static String clip(String text) {return text.codePointCount(0,text.length())<=LABEL?text:text.substring(0,text.offsetByCodePoints(0,LABEL));}
}
