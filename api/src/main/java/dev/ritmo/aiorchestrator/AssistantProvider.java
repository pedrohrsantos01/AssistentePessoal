package dev.ritmo.aiorchestrator;

import java.time.Duration;
import java.util.Optional;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/**
 * ADR-023: the effective provider of the server, from the environment (RITMO_AI_PROVIDER, RITMO_AI_API_KEY and the
 * optional RITMO_AI_MODEL, RITMO_AI_BASE_URL, RITMO_AI_EFFORT). An unknown provider id refuses the start, like any other
 * invalid configuration; a missing key keeps the assistant unavailable while the API serves everything else. The key is
 * handed to the adapter and never kept, printed or logged here.
 */
@Component
class AssistantProvider {
    final ProviderPreset preset;final String model;final Duration budget;final int dailyQuota;
    private final AssistantModelPort port;

    AssistantProvider(@Value("${ritmo.ai.provider:anthropic}") String provider,@Value("${ritmo.ai.api-key:}") String apiKey,
        @Value("${ritmo.ai.model:}") String model,@Value("${ritmo.ai.base-url:}") String baseUrl,@Value("${ritmo.ai.effort:}") String effort,
        @Value("${ritmo.ai.max-tokens:4096}") int maxTokens,@Value("${ritmo.ai.timeout-ms:8000}") int timeout,
        @Value("${ritmo.ai.daily-quota:50}") int dailyQuota) {
        preset=ProviderPreset.of(provider.strip()).orElseThrow(()->new IllegalStateException(
            "ritmo.ai.provider must be one of "+ProviderPreset.ALL.stream().map(ProviderPreset::id).toList()));
        if(maxTokens<256||maxTokens>32000) throw new IllegalStateException("ritmo.ai.max-tokens must be between 256 and 32000");
        if(timeout<1000||timeout>8000) throw new IllegalStateException("ritmo.ai.timeout-ms must be between 1000 and 8000");
        if(dailyQuota<1||dailyQuota>10000) throw new IllegalStateException("ritmo.ai.daily-quota must be between 1 and 10000");
        String url=baseUrl.isBlank()?preset.baseUrl():baseUrl.strip();
        if(!url.startsWith("https://")&&!url.startsWith("http://127.0.0.1:")&&!url.startsWith("http://localhost:"))
            throw new IllegalStateException("ritmo.ai.base-url must be an https address");
        this.model=model.isBlank()?preset.defaultModel():model.strip();
        if(!this.model.matches("[A-Za-z0-9._:/@-]{1,150}")) throw new IllegalStateException("ritmo.ai.model is not a model id");
        String chosenEffort=effort.isBlank()?preset.effort():effort.strip().equals("off")?null:effort.strip();
        if(chosenEffort!=null&&!chosenEffort.matches("none|minimal|low|medium|high|xhigh|max")) throw new IllegalStateException("ritmo.ai.effort is not an effort level");
        this.budget=Duration.ofMillis(timeout);this.dailyQuota=dailyQuota;
        String key=apiKey.strip();
        if(key.isEmpty()) port=null;
        else port=switch(preset.protocol()) {
            case ANTHROPIC_MESSAGES -> new AnthropicMessagesAdapter(url,key,this.model,chosenEffort,maxTokens,preset.strictTools());
            case OPENAI_COMPATIBLE -> new OpenAiCompatibleAdapter(preset,url,key,this.model,chosenEffort,maxTokens);
        };
        LoggerFactory.getLogger(AssistantProvider.class).info("assistant provider={} protocol={} model={} available={}",
            preset.id(),preset.protocol().wire,this.model,port!=null);
    }
    /** Empty while no key is configured: /ai/status says unavailable and /ai/interpret answers 503 ai_unavailable. */
    Optional<AssistantModelPort> port() {return Optional.ofNullable(port);}
    /** REQ-IA-018: what assistant_actions.model records, the prompt version with the effective model. */
    String modelRecord() {return AssistantPrompt.VERSION+":"+model;}
}
