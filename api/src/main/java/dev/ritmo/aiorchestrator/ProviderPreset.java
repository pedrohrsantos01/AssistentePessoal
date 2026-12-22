package dev.ritmo.aiorchestrator;

import java.util.List;
import java.util.Map;
import java.util.Optional;

/**
 * ADR-023 (Q158, Q162, Q164): a provider is configuration. Each preset fixes the protocol, base URL, default model,
 * label and country of processing shown in the consent (ISO 3166-1 alpha-2), and the protocol details of that provider.
 * A new provider that speaks one of the two protocols is a new entry here, without touching the assistant or the contract.
 *
 * @param effort reasoning effort sent by default, or null for none
 * @param strictTools tool schemas sent as strict (Anthropic structured tool use)
 * @param maxTokensField openai-compatible only: max_completion_tokens (OpenAI) or max_tokens (the other providers)
 * @param extraBody openai-compatible only: provider fields added to the request body
 */
record ProviderPreset(String id,Protocol protocol,String baseUrl,String defaultModel,String label,String country,
    String effort,boolean strictTools,String maxTokensField,Map<String,Object> extraBody) {

    enum Protocol {
        ANTHROPIC_MESSAGES("anthropic-messages"),OPENAI_COMPATIBLE("openai-compatible");
        final String wire;
        Protocol(String wire) {this.wire=wire;}
    }

    static final List<ProviderPreset> ALL=List.of(
        // REQ-IA-017 (Q150): the server default. Opus 5.5 always thinks; effort low keeps the 6 s p75 target in reach.
        // A smaller model (claude-haiku-5-5) is a cascade by RITMO_AI_MODEL, without code.
        new ProviderPreset("anthropic",Protocol.ANTHROPIC_MESSAGES,"https://api.anthropic.com","claude-opus-5-5","Anthropic","US",
            "low",true,"max_tokens",Map.of()),
        // A current OpenAI model with tool calling and short reasoning (issue 02 choice; replaceable by RITMO_AI_MODEL).
        new ProviderPreset("openai",Protocol.OPENAI_COMPATIBLE,"https://api.openai.com/v1","gpt-5-mini","OpenAI","US",
            "low",false,"max_completion_tokens",Map.of()),
        // REQ-IA-021: processing in China; the app warns about it in the choice and in the consent (country CN).
        new ProviderPreset("deepseek",Protocol.OPENAI_COMPATIBLE,"https://api.deepseek.com","deepseek-chat","DeepSeek","CN",
            null,false,"max_tokens",Map.of()),
        // REQ-IA-021: OpenRouter never routes to providers that keep or train on the data.
        new ProviderPreset("openrouter",Protocol.OPENAI_COMPATIBLE,"https://openrouter.ai/api/v1","anthropic/claude-opus-5-5","OpenRouter","US",
            "low",false,"max_tokens",Map.of("provider",Map.of("data_collection","deny"))));

    static Optional<ProviderPreset> of(String id) {return ALL.stream().filter(p->p.id.equals(id)).findFirst();}
}
