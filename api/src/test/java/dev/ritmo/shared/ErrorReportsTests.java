package dev.ritmo.shared;
import io.sentry.*;
import io.sentry.transport.ITransport;
import java.io.StringWriter;
import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;
import org.junit.jupiter.api.Test;
import org.springframework.context.annotation.*;
import org.springframework.mock.web.MockServletContext;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.context.support.AnnotationConfigWebApplicationContext;
import org.springframework.web.servlet.config.annotation.EnableWebMvc;
import static org.assertj.core.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

/** REQ-NFR-002/003 (Q166, Q356): only unexpected failures leave, and nothing written by a person leaves with them. */
class ErrorReportsTests {
    static final String DSN="https://"+"a".repeat(32)+"@o1.ingest.de.sentry.io/1",SECRET="Consulta da Marina marina@example.com";
    static final class Sent implements ITransportFactory {
        final List<String> bodies=new CopyOnWriteArrayList<>();
        @Override public ITransport create(SentryOptions options,RequestDetails details) {
            return new ITransport() {
                @Override public void send(SentryEnvelope envelope,Hint hint) {
                    for(var item:envelope.getItems()) try {
                        var out=new StringWriter();options.getSerializer().serialize(item.getEvent(options.getSerializer()),out);bodies.add(out.toString());
                    } catch(Exception e) {throw new IllegalStateException(e);}
                }
                @Override public void flush(long timeout) {}
                @Override public io.sentry.transport.RateLimiter getRateLimiter() {return null;}
                @Override public void close(boolean restarting) {}
                @Override public void close() {}
            };
        }
    }
    static RuntimeException refusal() {return new org.springframework.dao.DataIntegrityViolationException("Key (title)=("+SECRET+")",new java.sql.SQLException("row "+SECRET));}

    @Test void aReportCarriesClassesStackAndPlaceButNoTextOfTheFailure() {
        var sent=new Sent();var reports=new ErrorReports(DSN,"test",sent);
        reports.capture(refusal(),"job.sync-retention");
        assertThat(sent.bodies).hasSize(1);
        assertThat(sent.bodies.getFirst()).contains("DataIntegrityViolationException","SQLException","job.sync-retention","ErrorReportsTests")
            .doesNotContain("Marina","example.com","server_name","\"user\"","\"request\"","\"modules\"","\"extra\"");
    }
    @Test void theSameFailureIsReportedOnceWhileItRepeatsAndAnotherPlaceStillReports() {
        var sent=new Sent();var reports=new ErrorReports(DSN,"test",sent);
        for(int i=0;i<50;i++) reports.capture(refusal(),"job.a");
        reports.capture(refusal(),"job.b");
        assertThat(sent.bodies).hasSize(2);
    }
    @Test void theNumberOfDifferentFailuresKeptIsBounded() {
        var sent=new Sent();var reports=new ErrorReports(DSN,"test",sent);
        for(int i=0;i<ErrorReports.MAX_KEYS+20;i++) reports.capture(refusal(),"job."+i);
        assertThat(sent.bodies).hasSize(ErrorReports.MAX_KEYS);
    }
    @Test void withoutAnAddressNothingIsSentAndAnAddressOutsideTheEuStopsTheStart() {
        var off=new ErrorReports("","test");
        assertThat(off.enabled()).isFalse();assertThatCode(()->off.capture(refusal(),"job.a")).doesNotThrowAnyException();
        for(String wrong:List.of("x",DSN.replace(".de.",".us."),DSN.replace("https","http"),DSN.replace("sentry.io","sentry.io.evil.test"),DSN+"?x=1"))
            assertThatThrownBy(()->new ErrorReports(wrong,"test")).isInstanceOf(IllegalArgumentException.class).hasMessage("Invalid error report address");
    }
    @Test void aBrokenTransportNeverReachesTheCaller() {
        var reports=new ErrorReports(DSN,"test",(options,details)->{
            var transport=new Sent().create(options,details);
            return (ITransport)java.lang.reflect.Proxy.newProxyInstance(getClass().getClassLoader(),new Class<?>[]{ITransport.class},(proxy,method,arguments)->{
                if(method.getName().equals("send")) throw new IllegalStateException(SECRET);
                return method.invoke(transport,arguments);
            });
        });
        assertThatCode(()->reports.capture(refusal(),"job.a")).doesNotThrowAnyException();
    }

    @RestController static class Routes {
        @PostMapping("/tasks/{id}") void fail(@PathVariable String id,@RequestBody String body,@RequestParam String kind) {
            switch(kind) {
                case "storage"->throw refusal();
                case "defect"->throw new IllegalStateException(body);
                case "refused"->throw new HttpFailure(409,"conflict");
                default->throw new IllegalArgumentException(body);
            }
        }
    }
    @Configuration @EnableWebMvc static class Web {
        static Sent sent;
        @Bean ErrorReports reports() {sent=new Sent();return new ErrorReports(DSN,"test",sent);}
        @Bean HttpErrors errors() {return new HttpErrors();}
        @Bean Routes routes() {return new Routes();}
    }
    @Test void aRequestReportsTheRoutePatternAndKeepsTheAnswerOfHttpErrors() throws Exception {
        try(var context=new AnnotationConfigWebApplicationContext()) {
            context.setServletContext(new MockServletContext());context.register(Web.class);context.refresh();
            var http=MockMvcBuilders.webAppContextSetup(context).build();
            java.util.function.Function<String,org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder> call=kind->post("/tasks/id-da-marina?kind="+kind)
                .contentType("text/plain").header("Authorization","Bearer "+SECRET).content(SECRET);
            http.perform(call.apply("refused")).andExpect(status().isConflict());
            http.perform(call.apply("invalid")).andExpect(status().isBadRequest());
            assertThat(Web.sent.bodies).isEmpty();
            http.perform(call.apply("storage")).andExpect(status().isServiceUnavailable()).andExpect(jsonPath("$.error.code").value("temporarily_unavailable"));
            assertThatThrownBy(()->http.perform(call.apply("defect"))).hasRootCauseInstanceOf(IllegalStateException.class);
            assertThat(Web.sent.bodies).hasSize(2).allSatisfy(body->assertThat(body).contains("POST /tasks/{id}").doesNotContain("arina","example.com","Bearer","kind="));
        }
    }
}
