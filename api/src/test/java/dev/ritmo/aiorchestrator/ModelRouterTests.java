package dev.ritmo.aiorchestrator;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import dev.ritmo.aiorchestrator.AssistantModelPort.Failure;
import dev.ritmo.aiorchestrator.AssistantModelPort.FailureKind;
import dev.ritmo.aiorchestrator.AssistantModelPort.Request;
import dev.ritmo.aiorchestrator.AssistantModelPort.Result;
import dev.ritmo.aiorchestrator.AssistantModelPort.Source;
import dev.ritmo.aiorchestrator.AssistantModelPort.ToolCall;
import dev.ritmo.aiorchestrator.AssistantModelPort.Usage;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;

/** REQ-IA-023: which provider answers, with how much time, and what never goes to a second one. */
class ModelRouterTests {
    private static final Duration BUDGET=Duration.ofSeconds(8);
    private long now=1_000;

    /** A provider that takes some time and answers, or fails with a kind; it remembers the time it was given. */
    private final class Scripted implements AssistantModelPort {
        final List<Long> given=new ArrayList<>();final long takes;FailureKind fails;
        Scripted(long takes,FailureKind fails) {this.takes=takes;this.fails=fails;}
        @Override public Result call(Request request) {
            given.add(request.timeout().toMillis());now+=takes;
            if(fails!=null) throw new Failure(fails);
            return new Result(List.of(new ToolCall("create_task","{}")),new Usage(100,10,takes));
        }
    }
    private ModelRouter router(Scripted main,Scripted second) {
        return new ModelRouter(List.of(new ModelRouter.Endpoint(new Source("anthropic","a"),main),new ModelRouter.Endpoint(new Source("openai","b"),second)),BUDGET,()->now);
    }
    private static Request request(Duration timeout) {return new Request("s","u",List.of(),timeout);}

    @Test void theMainProviderAnswersAloneWhileItWorks() {
        var main=new Scripted(900,null);var second=new Scripted(900,null);
        var result=router(main,second).call(request(BUDGET));
        assertThat(result.source()).isEqualTo(new Source("anthropic","a"));
        assertThat(result.usage()).isEqualTo(new Usage(100,10,900));
        assertThat(second.given).isEmpty();
    }
    @ParameterizedTest @EnumSource(value=FailureKind.class,names={"UNAVAILABLE","PROVIDER_QUOTA","INVALID_KEY","MODEL_UNSUPPORTED"})
    void anOutageGoesToTheFallbackInTheSameRequestWithTheTimeLeft(FailureKind kind) {
        var main=new Scripted(500,kind);var second=new Scripted(900,null);
        var result=router(main,second).call(request(BUDGET));
        assertThat(result.source().provider()).isEqualTo("openai");
        assertThat(second.given).containsExactly(7500L);
        // The latency is the whole wait of the person.
        assertThat(result.usage()).isEqualTo(new Usage(100,10,1400));
    }
    @ParameterizedTest @EnumSource(value=FailureKind.class,names={"REFUSED","INVALID_OUTPUT"})
    void anAnswerOfTheModelIsNeverSentToAnotherProvider(FailureKind kind) {
        var second=new Scripted(900,null);
        assertThatThrownBy(()->router(new Scripted(500,kind),second).call(request(BUDGET))).isInstanceOfSatisfying(Failure.class,f->assertThat(f.kind).isEqualTo(kind));
        assertThat(second.given).isEmpty();
    }
    @Test void aTimeoutLeavesNoTimeButTheNextRequestStartsInTheFallback() {
        var main=new Scripted(8000,FailureKind.TIMEOUT);var second=new Scripted(900,null);var router=router(main,second);
        assertThatThrownBy(()->router.call(request(BUDGET))).isInstanceOfSatisfying(Failure.class,f->assertThat(f.kind).isEqualTo(FailureKind.TIMEOUT));
        assertThat(second.given).isEmpty();
        assertThat(router.call(request(BUDGET)).source().provider()).isEqualTo("openai");
        assertThat(second.given).containsExactly(8000L);assertThat(main.given).hasSize(1);
        // After the rest the main provider is first again.
        now+=ModelRouter.COOLDOWN.toMillis();main.fails=null;
        assertThat(router.call(request(BUDGET)).source().provider()).isEqualTo("anthropic");
    }
    @Test void aRestingProviderIsStillTheLastResort() {
        var main=new Scripted(200,FailureKind.UNAVAILABLE);var second=new Scripted(200,null);var router=router(main,second);
        router.call(request(BUDGET));
        main.fails=null;second.fails=FailureKind.UNAVAILABLE;
        assertThat(router.call(request(BUDGET)).source().provider()).isEqualTo("anthropic");
    }
    @Test void aShortRepairOutOfTimeOrABadRequestDoesNotRestTheProvider() {
        var main=new Scripted(700,FailureKind.TIMEOUT);var second=new Scripted(100,null);var router=router(main,second);
        assertThatThrownBy(()->router.call(request(Duration.ofMillis(700)))).isInstanceOf(Failure.class);
        main.fails=FailureKind.MODEL_UNSUPPORTED;
        router.call(request(BUDGET));
        main.fails=null;
        assertThat(router.call(request(BUDGET)).source().provider()).isEqualTo("anthropic");
    }
    @Test void bothOutIsTheLastFailure() {
        var router=router(new Scripted(100,FailureKind.INVALID_KEY),new Scripted(100,FailureKind.UNAVAILABLE));
        assertThatThrownBy(()->router.call(request(BUDGET))).isInstanceOfSatisfying(Failure.class,f->assertThat(f.kind).isEqualTo(FailureKind.UNAVAILABLE));
    }

    private static AssistantProvider provider(String main,String key,String second,String secondKey,String secondModel) {
        return new AssistantProvider(main,key,"","","",second,secondKey,secondModel,"","",4096,8000,50);
    }
    @Test void theConfigurationSaysWhoMayReceiveARequest() {
        var alone=provider("anthropic","k","openai","","");
        assertThat(alone.recipients()).containsExactly("anthropic");assertThat(alone.fallback).isNull();
        var both=provider("anthropic","k","openai","k2","");
        assertThat(both.recipients()).containsExactly("anthropic","openai");assertThat(both.fallback.id()).isEqualTo("openai");
        // Another model of the same company is a fallback without a new recipient.
        var same=provider("anthropic","k","anthropic","k","claude-haiku-5-5");
        assertThat(same.recipients()).containsExactly("anthropic");assertThat(same.fallback).isNull();
        // Only the fallback has a key: it is the effective provider.
        var onlySecond=provider("anthropic","","openai","k2","");
        assertThat(onlySecond.preset.id()).isEqualTo("openai");assertThat(onlySecond.recipients()).containsExactly("openai");
        var none=provider("deepseek","","openai","","");
        assertThat(none.port()).isEmpty();assertThat(none.preset.id()).isEqualTo("deepseek");
        assertThatThrownBy(()->provider("anthropic","k","outro","","")).isInstanceOf(IllegalStateException.class).hasMessageContaining("ritmo.ai.fallback.provider");
    }
}
