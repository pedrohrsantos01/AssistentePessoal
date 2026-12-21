package dev.ritmo.aiorchestrator;

import java.time.Duration;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/**
 * ADR-023: the effective providers of the server, from the environment: the main one (RITMO_AI_PROVIDER, RITMO_AI_API_KEY and
 * the optional RITMO_AI_MODEL, RITMO_AI_BASE_URL, RITMO_AI_EFFORT) and the fallback that answers when it is out (REQ-IA-023,
 * the same names with RITMO_AI_FALLBACK_). An unknown provider id refuses the start, like any other invalid configuration. A
 * fallback without key is off; without any key the assistant is unavailable while the API serves everything else. If only the
 * fallback has a key, it is the effective provider. The keys are handed to the adapters and never kept, printed or logged here.
 */
@Component
class AssistantProvider {
    private static final Logger LOG=LoggerFactory.getLogger(AssistantProvider.class);
    /** The provider shown first in the status and in the consent. */
    final ProviderPreset preset;
    /** The other company that may receive a request, or null; null too when the fallback is another model of the same one. */
    final ProviderPreset fallback;
    final Duration budget;final int dailyQuota;final int maxTokens;
    private final AssistantModelPort port;

    private record Configured(ProviderPreset preset,ModelRouter.Endpoint endpoint) {}

    AssistantProvider(@Value("${ritmo.ai.provider:anthropic}") String provider,@Value("${ritmo.ai.api-key:}") String apiKey,
        @Value("${ritmo.ai.model:}") String model,@Value("${ritmo.ai.base-url:}") String baseUrl,@Value("${ritmo.ai.effort:}") String effort,
        @Value("${ritmo.ai.fallback.provider:openai}") String fallbackProvider,@Value("${ritmo.ai.fallback.api-key:}") String fallbackKey,
        @Value("${ritmo.ai.fallback.model:}") String fallbackModel,@Value("${ritmo.ai.fallback.base-url:}") String fallbackBaseUrl,
        @Value("${ritmo.ai.fallback.effort:}") String fallbackEffort,
        @Value("${ritmo.ai.max-tokens:4096}") int maxTokens,@Value("${ritmo.ai.timeout-ms:8000}") int timeout,
        @Value("${ritmo.ai.daily-quota:50}") int dailyQuota) {
        if(maxTokens<256||maxTokens>32000) throw new IllegalStateException("ritmo.ai.max-tokens must be between 256 and 32000");
        if(timeout<1000||timeout>8000) throw new IllegalStateException("ritmo.ai.timeout-ms must be between 1000 and 8000");
        if(dailyQuota<1||dailyQuota>10000) throw new IllegalStateException("ritmo.ai.daily-quota must be between 1 and 10000");
        this.budget=Duration.ofMillis(timeout);this.dailyQuota=dailyQuota;this.maxTokens=maxTokens;
        var main=configured("ritmo.ai",provider,apiKey,model,baseUrl,effort,maxTokens);
        var second=configured("ritmo.ai.fallback",fallbackProvider,fallbackKey,fallbackModel,fallbackBaseUrl,fallbackEffort,maxTokens);
        var usable=new ArrayList<Configured>();
        if(main.endpoint!=null) usable.add(main);
        if(second.endpoint!=null) usable.add(second);
        preset=(usable.isEmpty()?main:usable.getFirst()).preset;
        fallback=usable.size()==2&&!second.preset.id().equals(preset.id())?second.preset:null;
        port=usable.isEmpty()?null:new ModelRouter(usable.stream().map(Configured::endpoint).toList(),budget);
    }
    private static Configured configured(String prefix,String provider,String apiKey,String model,String baseUrl,String effort,int maxTokens) {
        var preset=ProviderPreset.of(provider.strip()).orElseThrow(()->new IllegalStateException(
            prefix+".provider must be one of "+ProviderPreset.ALL.stream().map(ProviderPreset::id).toList()));
        String url=baseUrl.isBlank()?preset.baseUrl():baseUrl.strip();
        if(!url.startsWith("https://")&&!url.startsWith("http://127.0.0.1:")&&!url.startsWith("http://localhost:"))
            throw new IllegalStateException(prefix+".base-url must be an https address");
        String chosenModel=model.isBlank()?preset.defaultModel():model.strip();
        if(!chosenModel.matches("[A-Za-z0-9._:/@-]{1,150}")) throw new IllegalStateException(prefix+".model is not a model id");
        String chosenEffort=effort.isBlank()?preset.effort():effort.strip().equals("off")?null:effort.strip();
        if(chosenEffort!=null&&!chosenEffort.matches("none|minimal|low|medium|high|xhigh|max")) throw new IllegalStateException(prefix+".effort is not an effort level");
        String key=apiKey.strip();
        LOG.info("assistant {} provider={} protocol={} model={} available={}",prefix.endsWith("fallback")?"fallback":"main",
            preset.id(),preset.protocol().wire,chosenModel,!key.isEmpty());
        if(key.isEmpty()) return new Configured(preset,null);
        var adapter=adapter(preset,url,key,chosenModel,chosenEffort,maxTokens,preset.strictTools());
        return new Configured(preset,new ModelRouter.Endpoint(new AssistantModelPort.Source(preset.id(),chosenModel),adapter));
    }
    /** The adapter of the preset's protocol, for the server's key and for a person's own (REQ-IA-019). */
    static AssistantModelPort adapter(ProviderPreset preset,String url,String key,String model,String effort,int maxTokens,boolean strictTools) {
        return switch(preset.protocol()) {
            case ANTHROPIC_MESSAGES -> new AnthropicMessagesAdapter(url,key,model,effort,maxTokens,strictTools);
            case OPENAI_COMPATIBLE -> new OpenAiCompatibleAdapter(preset,url,key,model,effort,maxTokens);
        };
    }
    /** Empty while no key is configured: /ai/status says unavailable and /ai/interpret answers 503 ai_unavailable. */
    Optional<AssistantModelPort> port() {return Optional.ofNullable(port);}
    /** Every company of the server that may receive a request: the consent must cover all of them (Q184, REQ-IA-023). */
    Set<String> recipients() {return recipients(preset,fallback);}
    static Set<String> recipients(ProviderPreset main,ProviderPreset fallback) {
        var ids=new LinkedHashSet<String>(List.of(main.id()));
        if(fallback!=null) ids.add(fallback.id());
        return ids;
    }
}
