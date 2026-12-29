package dev.ritmo.shared;

import io.sentry.*;
import io.sentry.protocol.*;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.regex.Pattern;
import jakarta.annotation.PreDestroy;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.Ordered;
import org.springframework.stereotype.Component;
import org.springframework.web.ErrorResponse;
import org.springframework.web.servlet.*;

/**
 * REQ-NFR-002/003 (Q166, Q354, Q356): unexpected failures of the API, sent to Sentry in the EU. Off without an address.
 * A report is rebuilt from an allow list: exception classes, stack, route pattern and job name. The exception text never
 * leaves, because a database error quotes the row it refused. No account id, address, header, query or body is read.
 */
@Component
public class ErrorReports implements HandlerExceptionResolver,Ordered {
    private static final Pattern DSN=Pattern.compile("https://[0-9a-f]{32}@o\\d+\\.ingest\\.de\\.sentry\\.io/\\d+");
    /** One outage repeats the same failure on every request; the plan is small and repetition adds nothing. */
    static final long QUIET_MS=600_000;static final int MAX_KEYS=200;
    private final ISentryClient client;private final Map<String,Long> recent=new ConcurrentHashMap<>();

    @Autowired ErrorReports(@Value("${ritmo.error-reports.dsn:}") String dsn,@Value("${ritmo.error-reports.environment:production}") String environment) {
        this(dsn,environment,null);
    }
    ErrorReports(String dsn,String environment,ITransportFactory transport) {
        if(dsn==null||dsn.isBlank()) {client=null;return;}
        if(!DSN.matcher(dsn).matches()) throw new IllegalArgumentException("Invalid error report address");
        var options=new SentryOptions();
        options.setDsn(dsn);options.setEnvironment(environment);options.setRelease("ritmo-api");
        options.setAttachServerName(false);options.setSendModules(false);options.setAttachThreads(false);
        options.setSendClientReports(false);options.setEnableUncaughtExceptionHandler(false);options.setMaxBreadcrumbs(0);
        options.setConnectionTimeoutMillis(5000);options.setReadTimeoutMillis(5000);options.setMaxQueueSize(30);options.addInAppInclude("dev.ritmo");
        options.setBeforeSend((event,hint)->filter(event));
        if(transport!=null) options.setTransportFactory(transport);
        client=new SentryClient(options);
    }
    public boolean enabled() {return client!=null;}

    /** Reporting never changes the outcome of what failed. {@code where} is a constant of the code, never a value. */
    public void capture(Throwable failure,String where) {
        if(client==null) return;
        try {
            if(!first(failure.getClass().getName()+" "+where)) return;
            var event=new SentryEvent(failure);event.setLevel(SentryLevel.ERROR);event.setTag("where",where);
            client.captureEvent(event);
        } catch(RuntimeException refused) {LoggerFactory.getLogger(ErrorReports.class).warn("error_report_failed type={}",refused.getClass().getSimpleName());}
    }
    private boolean first(String key) {
        long now=System.currentTimeMillis();
        if(recent.size()>=MAX_KEYS) recent.values().removeIf(at->now-at>=QUIET_MS);
        if(recent.size()>=MAX_KEYS&&!recent.containsKey(key)) return false;
        boolean[] accepted={false};
        recent.compute(key,(ignored,at)->{if(at!=null&&now-at<QUIET_MS) return at;accepted[0]=true;return now;});
        return accepted[0];
    }
    static SentryEvent filter(SentryEvent event) {
        if(event.getExceptions()==null||event.getExceptions().isEmpty()) return null;
        var clean=new SentryEvent();
        clean.setEventId(event.getEventId());clean.setTimestamp(event.getTimestamp());clean.setLevel(event.getLevel());clean.setPlatform(event.getPlatform());
        clean.setRelease(event.getRelease());clean.setEnvironment(event.getEnvironment());clean.setSdk(event.getSdk());
        String where=event.getTag("where");if(where!=null) clean.setTag("where",where);
        var exceptions=new ArrayList<SentryException>();
        for(var source:event.getExceptions()) {
            var exception=new SentryException();exception.setType(source.getType());exception.setModule(source.getModule());
            if(source.getStacktrace()!=null&&source.getStacktrace().getFrames()!=null) {
                var frames=new ArrayList<SentryStackFrame>();
                for(var from:source.getStacktrace().getFrames()) {
                    var frame=new SentryStackFrame();frame.setModule(from.getModule());frame.setFunction(from.getFunction());
                    frame.setFilename(from.getFilename());frame.setLineno(from.getLineno());frame.setInApp(from.isInApp());frames.add(frame);
                }
                exception.setStacktrace(new SentryStackTrace(frames));
            }
            exceptions.add(exception);
        }
        clean.setExceptions(exceptions);return clean;
    }

    /** Sees every failure of a request before HttpErrors answers it, and leaves the answer to HttpErrors. */
    @Override public ModelAndView resolveException(HttpServletRequest request,HttpServletResponse response,Object handler,Exception failure) {
        if(client!=null&&unexpected(failure)) {
            Object route=request.getAttribute(HandlerMapping.BEST_MATCHING_PATTERN_ATTRIBUTE);
            capture(failure,request.getMethod()+" "+(route==null?"unmatched":route));
        }
        return null;
    }
    @Override public int getOrder() {return Ordered.HIGHEST_PRECEDENCE;}
    /** What HttpErrors turns into a 4xx, or a refusal decided by the domain, is an answer and not a defect. */
    static boolean unexpected(Exception failure) {
        return !(failure instanceof HttpFailure||failure instanceof BusinessFailure||failure instanceof IllegalArgumentException
            ||failure instanceof org.springframework.dao.DuplicateKeyException||failure instanceof org.springframework.http.converter.HttpMessageNotReadableException
            ||failure instanceof ErrorResponse response&&response.getStatusCode().is4xxClientError()
            ||failure instanceof jakarta.servlet.ServletException
            ||failure instanceof org.springframework.security.access.AccessDeniedException
            ||failure instanceof org.springframework.security.core.AuthenticationException
            ||failure instanceof java.io.IOException); // The person's connection ended while the answer was being written.
    }
    @PreDestroy void close() {if(client!=null) client.close();}
}
