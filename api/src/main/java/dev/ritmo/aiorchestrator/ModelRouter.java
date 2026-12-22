package dev.ritmo.aiorchestrator;

import java.time.Duration;
import java.util.List;
import java.util.concurrent.atomic.AtomicLongArray;
import java.util.function.LongSupplier;
import java.util.stream.IntStream;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * REQ-IA-023: the port over the configured providers, in order of preference. When one is out (down, out of time, out of
 * credit, key refused, model missing) the next one answers the same request with the time that is left; the total never
 * passes the budget of the request (Q163). An answer is an answer: a refusal or an unreadable output is never sent to
 * another provider.
 *
 * <p>A provider that failed rests for {@link #COOLDOWN}: meanwhile the other goes first with the whole budget, so an outage
 * that only shows as a timeout costs one request and not every one. A resting provider is still tried last.
 */
final class ModelRouter implements AssistantModelPort {
    private static final Logger LOG=LoggerFactory.getLogger(ModelRouter.class);
    static final Duration COOLDOWN=Duration.ofSeconds(30);
    /** Below this a second provider would only spend the rest of the budget timing out. */
    static final long MIN_ATTEMPT_MS=1000;

    record Endpoint(Source source,AssistantModelPort port) {}

    private final List<Endpoint> endpoints;private final Duration budget;private final LongSupplier millis;private final AtomicLongArray restingUntil;

    ModelRouter(List<Endpoint> endpoints,Duration budget) {this(endpoints,budget,()->System.nanoTime()/1_000_000);}
    ModelRouter(List<Endpoint> endpoints,Duration budget,LongSupplier millis) {
        this.endpoints=List.copyOf(endpoints);this.budget=budget;this.millis=millis;this.restingUntil=new AtomicLongArray(endpoints.size());
        long now=millis.getAsLong();
        for(int i=0;i<endpoints.size();i++) restingUntil.set(i,now);
    }

    @Override public Result call(Request request) {
        long started=millis.getAsLong();
        Usage spent=Usage.NONE;Failure last=null;
        for(int index:order(started)) {
            long left=request.timeout().toMillis()-(millis.getAsLong()-started);
            if(last!=null&&left<MIN_ATTEMPT_MS) break;
            var endpoint=endpoints.get(index);
            try {
                var result=endpoint.port.call(last==null?request:new Request(request.system(),request.user(),request.tools(),Duration.ofMillis(left)));
                restingUntil.set(index,millis.getAsLong());
                var usage=last==null?result.usage():new Usage(spent.tokensIn()+result.usage().tokensIn(),spent.tokensOut()+result.usage().tokensOut(),millis.getAsLong()-started);
                return new Result(result.calls(),usage,endpoint.source);
            } catch(Failure failure) {
                LOG.warn("assistant_provider_failure provider={} kind={}",endpoint.source.provider(),failure.kind);
                spent=spent.plus(failure.usage);last=new Failure(failure.kind,spent);
                if(!outage(failure.kind)) throw last;
                if(rests(failure.kind,left)) restingUntil.set(index,millis.getAsLong()+COOLDOWN.toMillis());
            }
        }
        throw last;
    }
    /** The configured order, with the resting ones last. */
    private int[] order(long now) {
        return IntStream.range(0,endpoints.size()).boxed().sorted((a,b)->Boolean.compare(restingUntil.get(a)-now>0,restingUntil.get(b)-now>0)).mapToInt(i->i).toArray();
    }
    private static boolean outage(FailureKind kind) {
        return switch(kind) {
            case UNAVAILABLE,TIMEOUT,PROVIDER_QUOTA,INVALID_KEY,MODEL_UNSUPPORTED -> true;
            case INVALID_OUTPUT,REFUSED -> false;
        };
    }
    /** A 400 may be about this one request, and a timeout about the little time a repair had left: neither says the provider is out. */
    private boolean rests(FailureKind kind,long given) {
        return kind!=FailureKind.MODEL_UNSUPPORTED&&(kind!=FailureKind.TIMEOUT||given*2>=budget.toMillis());
    }
}
