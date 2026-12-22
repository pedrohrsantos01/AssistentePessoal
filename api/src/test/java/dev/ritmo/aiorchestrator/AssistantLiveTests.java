package dev.ritmo.aiorchestrator;

import static dev.ritmo.aiorchestrator.AssistantFixtures.request;
import static org.assertj.core.api.Assertions.assertThat;

import dev.ritmo.shared.Contract;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;

/**
 * REQ-IA-022: the only test that reaches a real provider, off by default and never in CI. To run it, with the key in the
 * environment (never in a file): RITMO_AI_LIVE_KEY, and optionally RITMO_AI_LIVE_PROVIDER (anthropic, openai, deepseek,
 * openrouter; default anthropic) and RITMO_AI_LIVE_MODEL. It spends a few cents of the provider's credit.
 */
@EnabledIfEnvironmentVariable(named="RITMO_AI_LIVE_KEY",matches=".+")
class AssistantLiveTests {
    @Test void theEffectiveProviderTurnsASentenceIntoAValidProposal() throws Exception {
        String provider=System.getenv().getOrDefault("RITMO_AI_LIVE_PROVIDER","anthropic");
        var effective=new AssistantProvider(provider,System.getenv("RITMO_AI_LIVE_KEY"),System.getenv().getOrDefault("RITMO_AI_LIVE_MODEL",""),"","","openai","","","","",4096,8000,50);
        var interpreter=new Interpreter(effective.port().orElseThrow(),new AssistantPrompt(),new Contract(),effective.budget);
        var outcome=interpreter.interpret("01996500-0000-7000-8000-000000000000",request("cria a tarefa comprar pão amanhã às 3"));
        assertThat(outcome.response()).as(outcome.rows().toString()).isNotNull();
        var proposal=outcome.response().at("/proposals/0");
        assertThat(proposal.path("tool").asString()).isEqualTo("create_task");
        assertThat(proposal.at("/args/dueDate").asString()).isEqualTo("2026-12-21");
        assertThat(proposal.at("/args/dueTime").asString()).isEqualTo("15:00");
        assertThat(outcome.usage().tokensIn()).isPositive();
    }
}
