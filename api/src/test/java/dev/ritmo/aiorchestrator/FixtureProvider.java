package dev.ritmo.aiorchestrator;

import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import dev.ritmo.shared.Json;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.TreeMap;
import java.util.concurrent.ConcurrentLinkedDeque;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import tools.jackson.databind.JsonNode;

/**
 * REQ-IA-022: a provider on 127.0.0.1 answering recorded fixtures (src/test/resources/fixtures/assistant/{protocol}). The
 * adapters reach it through their base URL, exactly as they reach the real provider; no test touches the network.
 */
final class FixtureProvider implements AutoCloseable {
    record Reply(int status,String body,long delayMs) {}
    /** What the adapter sent: path, headers (lower-case names) and the JSON body. */
    record Received(String path,Map<String,String> headers,JsonNode body) {}

    private final HttpServer server;private final ExecutorService executor=Executors.newVirtualThreadPerTaskExecutor();
    private final ConcurrentLinkedDeque<Reply> replies=new ConcurrentLinkedDeque<>();
    final List<Received> received=new CopyOnWriteArrayList<>();

    FixtureProvider() {
        try {server=HttpServer.create(new InetSocketAddress(InetAddress.getLoopbackAddress(),0),0);}
        catch(IOException e) {throw new UncheckedIOException(e);}
        server.setExecutor(executor);server.createContext("/",this::handle);server.start();
    }
    String origin() {return "http://127.0.0.1:"+server.getAddress().getPort();}

    static String fixture(String name) {
        try(var input=FixtureProvider.class.getResourceAsStream("/fixtures/assistant/"+name+".json")) {
            if(input==null) throw new IllegalArgumentException("fixture missing: "+name);
            return new String(input.readAllBytes(),StandardCharsets.UTF_8);
        } catch(IOException e) {throw new UncheckedIOException(e);}
    }
    FixtureProvider reply(String name) {return reply(200,name,0);}
    FixtureProvider reply(int status,String name) {return reply(status,name,0);}
    FixtureProvider reply(int status,String name,long delayMs) {replies.add(new Reply(status,fixture(name),delayMs));return this;}
    Received last() {return received.getLast();}

    private void handle(HttpExchange exchange) throws IOException {
        try(exchange) {
            String raw=new String(exchange.getRequestBody().readAllBytes(),StandardCharsets.UTF_8);
            var headers=new TreeMap<String,String>();
            exchange.getRequestHeaders().forEach((name,values)->headers.put(name.toLowerCase(Locale.ROOT),String.join(",",values)));
            received.add(new Received(exchange.getRequestURI().getPath(),headers,raw.isEmpty()?Json.object():Json.read(raw)));
            var reply=replies.poll();
            if(reply==null) reply=new Reply(500,"{\"error\":{\"message\":\"no fixture queued\"}}",0);
            if(reply.delayMs()>0) {
                try {Thread.sleep(reply.delayMs());} catch(InterruptedException e) {Thread.currentThread().interrupt();return;}
            }
            byte[] body=reply.body().getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().add("Content-Type","application/json");
            exchange.getResponseHeaders().add("request-id","req_01Fixture");
            try {
                exchange.sendResponseHeaders(reply.status(),body.length);
                exchange.getResponseBody().write(body);
            } catch(IOException clientGone) {
                // The adapter gave up first (timeout): nothing to answer.
            }
        }
    }
    @Override public void close() {server.stop(0);executor.shutdownNow();}
}
