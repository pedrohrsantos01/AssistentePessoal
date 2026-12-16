package dev.ritmo;

import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import dev.ritmo.shared.Json;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.net.URI;
import java.net.URLDecoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.Base64;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.testcontainers.postgresql.PostgreSQLContainer;
import tools.jackson.databind.JsonNode;
import static org.assertj.core.api.Assertions.assertThat;

/**
 * Issue 01 of the Agenda slice (REQ-AGD-001, 001a, 001b, 005a; Q140, Q142, Q181, Q332, Q334, Q335): OAuth against a
 * simulated Google, the signed state bound to the session, the encrypted token, the calendarAccount stream and isolation.
 */
@SpringBootTest(webEnvironment=SpringBootTest.WebEnvironment.RANDOM_PORT)
class AgendaConnectionTests {
    static final PostgreSQLContainer POSTGRES=new PostgreSQLContainer("postgres@sha256:5a5a84b19854a9ffaa54082c166ff4ec27473a361e496e5ea167f298f2da9722");
    static final SimulatedGoogle GOOGLE=new SimulatedGoogle();
    static final String READONLY="https://www.googleapis.com/auth/calendar.readonly";
    static final byte[] OLD_KEY=new byte[32],CURRENT_KEY=new byte[32];
    static {
        java.util.Arrays.fill(OLD_KEY,(byte)7);java.util.Arrays.fill(CURRENT_KEY,(byte)9);
        POSTGRES.start();
        try(var connection=DriverManager.getConnection(POSTGRES.getJdbcUrl(),POSTGRES.getUsername(),POSTGRES.getPassword());var statement=connection.createStatement()) {
            statement.execute("CREATE ROLE ritmo_domain LOGIN PASSWORD 'test-domain'; CREATE ROLE ritmo_identity LOGIN PASSWORD 'test-identity';");
        } catch(SQLException e) {throw new ExceptionInInitializerError(e);}
    }
    @DynamicPropertySource static void properties(DynamicPropertyRegistry properties) {
        properties.add("server.address",()->"127.0.0.1");
        properties.add("ritmo.sync-retention.enabled",()->false);
        properties.add("ritmo.agenda.polling-enabled",()->false);
        for(String scope:List.of("api-ip","account","login","register","reset-request","reset-confirm","refresh","revoke"))
            properties.add("ritmo.rate-limits."+scope+".capacity",()->1000000);
        properties.add("spring.datasource.url",POSTGRES::getJdbcUrl);
        properties.add("spring.datasource.username",()->"ritmo_domain");
        properties.add("spring.datasource.password",()->"test-domain");
        properties.add("spring.flyway.url",POSTGRES::getJdbcUrl);
        properties.add("spring.flyway.user",POSTGRES::getUsername);
        properties.add("spring.flyway.password",POSTGRES::getPassword);
        properties.add("ritmo.identity.url",POSTGRES::getJdbcUrl);
        properties.add("ritmo.identity.username",()->"ritmo_identity");
        properties.add("ritmo.identity.password",()->"test-identity");
        properties.add("ritmo.signing-key",()->Base64.getEncoder().encodeToString(new byte[32]));
        properties.add("ritmo.recovery.origin",()->"https://api.example.test");
        properties.add("ritmo.recovery.from",()->"no-reply@example.test");
        properties.add("ritmo.google.client-id",()->"fixture-client");
        properties.add("ritmo.google.client-secret",()->"fixture-client-secret");
        properties.add("ritmo.google.redirect-uri",()->"https://api.example.test/api/v1/agenda/google/callback");
        properties.add("ritmo.google.authorization-url",()->GOOGLE.origin()+"/o/oauth2/v2/auth");
        properties.add("ritmo.google.token-url",()->GOOGLE.origin()+"/token");
        properties.add("ritmo.google.revocation-url",()->GOOGLE.origin()+"/revoke");
        properties.add("ritmo.google.calendar-url",()->GOOGLE.origin()+"/calendar/v3");
        // Q142: the current key seals; the previous one still opens.
        properties.add("ritmo.calendar.token-key",()->"k2:"+Base64.getEncoder().encodeToString(CURRENT_KEY)+",k1:"+Base64.getEncoder().encodeToString(OLD_KEY));
    }
    @LocalServerPort int port;

    /** OAuth authorization, token, revocation and the primary calendar, as Google answers them. */
    static final class SimulatedGoogle {
        record Grant(String challenge,String email,List<String> scopes) {}
        final Map<String,Grant> codes=new ConcurrentHashMap<>();
        final Map<String,String> accessEmails=new ConcurrentHashMap<>();
        /** Extra calendars of each Google account, besides the primary one; tests change them to simulate Google. */
        final Map<String,List<JsonNode>> extras=new ConcurrentHashMap<>();
        List<JsonNode> calendarsOf(String email) {
            var list=new ArrayList<JsonNode>();
            list.add(Json.object().put("id",email).put("summary",email).put("backgroundColor","#9fe1e7").put("primary",true));
            list.add(Json.object().put("id","pt-br.brazilian#holiday@group.v.calendar.google.com").put("summary","Feriados no Brasil").put("backgroundColor","#16a765"));
            list.add(Json.object().put("id","addressbook#contacts@group.v.calendar.google.com").put("summary","Aniversários"));
            list.addAll(extras.getOrDefault(email,List.of()));
            return list;
        }
        /** The event list of one calendar with Google's change history: each write gets the next version. */
        static final class Events {
            final List<JsonNode> items=new ArrayList<>();final List<Integer> versions=new ArrayList<>();int version;boolean expired;
        }
        final Map<String,Events> events=new ConcurrentHashMap<>();
        final Map<String,String> refreshEmails=new ConcurrentHashMap<>();
        final Map<String,String> latestRefresh=new ConcurrentHashMap<>();
        /** Google out of service: the token and Calendar endpoints answer 503. */
        volatile boolean unavailable;
        /** The server's own OAuth client is refused (rotated secret, deleted client): Google answers invalid_client. */
        volatile boolean clientRejected;
        final AtomicInteger renewals=new AtomicInteger();
        /** Every event list request, as {@code calendarId?query}. */
        final List<String> eventRequests=new CopyOnWriteArrayList<>();
        synchronized void put(String calendar,JsonNode event) {
            var list=events.computeIfAbsent(calendar,k->new Events());
            int at=-1;for(int i=0;i<list.items.size();i++) if(list.items.get(i).path("id").asString().equals(event.path("id").asString())) at=i;
            if(at>=0) {list.items.remove(at);list.versions.remove(at);}
            list.items.add(event);list.versions.add(++list.version);
        }
        void cancel(String calendar,String id) {put(calendar,Json.object().put("id",id).put("status","cancelled"));}
        /** Google forgets an event without a change record, as only a full load can show. */
        synchronized void forget(String calendar,String id) {
            var list=events.get(calendar);
            for(int i=list.items.size()-1;i>=0;i--) if(list.items.get(i).path("id").asString().equals(id)) {list.items.remove(i);list.versions.remove(i);}
        }
        synchronized void expire(String calendar) {events.get(calendar).expired=true;}
        List<String> requestsOf(String calendar) {return eventRequests.stream().filter(r->r.startsWith(calendar+"?")).toList();}
        private void events(HttpExchange exchange) throws IOException {
            if(unavailable) {answer(exchange,503,"{}");return;}
            if(!accessEmails.containsKey(exchange.getRequestHeaders().getFirst("Authorization").substring(7))) {answer(exchange,401,"{}");return;}
            String path=exchange.getRequestURI().getRawPath();
            String calendar=URLDecoder.decode(path.substring("/calendar/v3/calendars/".length(),path.length()-"/events".length()),StandardCharsets.UTF_8);
            var query=decode(exchange.getRequestURI().getRawQuery());
            eventRequests.add(calendar+"?"+exchange.getRequestURI().getRawQuery());
            var body=Json.object();var items=Json.array();
            synchronized(this) {
                var list=events.computeIfAbsent(calendar,k->new Events());
                var result=new ArrayList<JsonNode>();
                if(query.containsKey("syncToken")) {
                    if(list.expired) {answer(exchange,410,"{\"error\":{\"code\":410}}");return;}
                    int since=Integer.parseInt(query.get("syncToken").substring(1));
                    for(int i=0;i<list.items.size();i++) if(list.versions.get(i)>since) result.add(list.items.get(i));
                } else {
                    list.expired=false;
                    // The full load leaves out cancelled events and those that ended before timeMin.
                    var since=java.time.Instant.parse(query.get("timeMin"));
                    for(var item:list.items) if(!item.path("status").asString().equals("cancelled")&&end(item).isAfter(since)) result.add(item);
                }
                int offset=Integer.parseInt(query.getOrDefault("pageToken","0"));
                result.subList(offset,Math.min(offset+50,result.size())).forEach(items::add);
                if(offset+50<result.size()) body.put("nextPageToken",Integer.toString(offset+50));
                else body.put("nextSyncToken","v"+list.version);
            }
            body.put("timeZone","America/Sao_Paulo");body.set("items",items);
            answer(exchange,200,body.toString());
        }
        private static java.time.Instant end(JsonNode item) {
            var end=item.path("end");
            if(end.has("dateTime")) return java.time.OffsetDateTime.parse(end.path("dateTime").asString()).toInstant();
            if(end.has("date")) return java.time.LocalDate.parse(end.path("date").asString()).atStartOfDay(java.time.ZoneOffset.UTC).toInstant();
            return java.time.OffsetDateTime.parse(item.path("start").path("dateTime").asString()).toInstant().plusSeconds(3600);
        }
        final List<String> revoked=new CopyOnWriteArrayList<>();
        final AtomicInteger sequence=new AtomicInteger();
        final HttpServer server;
        SimulatedGoogle() {
            try {server=HttpServer.create(new InetSocketAddress("127.0.0.1",0),0);} catch(IOException e) {throw new ExceptionInInitializerError(e);}
            server.createContext("/token",this::token);
            server.createContext("/revoke",exchange->{revoked.add(form(exchange).get("token"));answer(exchange,200,"{}");});
            // Two pages: the list of the Google account the person consented with (primary id = e-mail).
            server.createContext("/calendar/v3/users/me/calendarList",exchange->{
                if(unavailable) {answer(exchange,503,"{}");return;}
                String email=accessEmails.get(exchange.getRequestHeaders().getFirst("Authorization").substring(7));
                if(email==null) {answer(exchange,401,"{}");return;}
                var list=calendarsOf(email);
                boolean second=exchange.getRequestURI().getRawQuery().contains("pageToken=page-2");
                int split=list.size()/2;
                var items=Json.array();
                for(var calendar:second?list.subList(split,list.size()):list.subList(0,split)) items.add(calendar);
                var body=Json.object();body.set("items",items);
                if(!second) body.put("nextPageToken","page-2");
                answer(exchange,200,body.toString());
            });
            server.createContext("/calendar/v3/calendars/",this::events);
            server.start();
        }
        String origin() {return "http://127.0.0.1:"+server.getAddress().getPort();}
        /** The consent: the person accepts as {@code email}, granting {@code scopes}. */
        String consent(String authorizationUrl,String email,List<String> scopes) {
            String code="4/fixture-code-"+sequence.incrementAndGet();
            codes.put(code,new Grant(query(authorizationUrl).get("code_challenge"),email,scopes));
            return code;
        }
        private void token(HttpExchange exchange) throws IOException {
            var form=form(exchange);
            if("refresh_token".equals(form.get("grant_type"))) {
                renewals.incrementAndGet();
                if(unavailable) {answer(exchange,503,"{}");return;}
                if(clientRejected||!form.get("client_secret").equals("fixture-client-secret")) {answer(exchange,401,"{\"error\":\"invalid_client\"}");return;}
                String email=refreshEmails.get(form.get("refresh_token"));
                if(email==null) {answer(exchange,400,"{\"error\":\"invalid_grant\"}");return;}
                String access="access-"+sequence.incrementAndGet();accessEmails.put(access,email);
                answer(exchange,200,Json.object().put("access_token",access).put("expires_in",3599).put("token_type","Bearer").toString());
                return;
            }
            var grant=codes.remove(form.get("code"));
            if(grant==null||!form.get("client_secret").equals("fixture-client-secret")||!challenge(form.get("code_verifier")).equals(grant.challenge())) {answer(exchange,400,"{\"error\":\"invalid_grant\"}");return;}
            int n=sequence.incrementAndGet();String access="access-"+n;accessEmails.put(access,grant.email());
            refreshEmails.put("refresh-secret-"+n,grant.email());latestRefresh.put(grant.email(),"refresh-secret-"+n);
            answer(exchange,200,Json.object().put("access_token",access).put("refresh_token","refresh-secret-"+n).put("expires_in",3599)
                .put("scope",String.join(" ",grant.scopes())).put("token_type","Bearer").toString());
        }
        static String challenge(String verifier) {
            try {return Base64.getUrlEncoder().withoutPadding().encodeToString(MessageDigest.getInstance("SHA-256").digest(verifier.getBytes(StandardCharsets.US_ASCII)));}
            catch(Exception e) {throw new IllegalStateException(e);}
        }
        private static Map<String,String> form(HttpExchange exchange) throws IOException {
            return decode(new String(exchange.getRequestBody().readAllBytes(),StandardCharsets.UTF_8));
        }
        static Map<String,String> query(String url) {return decode(URI.create(url).getRawQuery());}
        private static Map<String,String> decode(String text) {
            var values=new HashMap<String,String>();
            for(String pair:text.split("&")) {int eq=pair.indexOf('=');values.put(URLDecoder.decode(pair.substring(0,eq),StandardCharsets.UTF_8),URLDecoder.decode(pair.substring(eq+1),StandardCharsets.UTF_8));}
            return values;
        }
        private static void answer(HttpExchange exchange,int status,String body) throws IOException {
            byte[] bytes=body.getBytes(StandardCharsets.UTF_8);exchange.getResponseHeaders().add("Content-Type","application/json");
            exchange.sendResponseHeaders(status,bytes.length);exchange.getResponseBody().write(bytes);exchange.close();
        }
    }

    private HttpResponse<String> send(String method,String path,String token,String body,Map<String,String> extra) throws Exception {
        var request=HttpRequest.newBuilder(URI.create("http://127.0.0.1:"+port+"/api/v1/"+path))
            .header("Content-Type","application/json").header("X-Ritmo-Protocol","m1.1").header("X-App-Version","0.1.0");
        if(token!=null) request.header("Authorization","Bearer "+token);
        extra.forEach(request::header);
        request.method(method,body==null?HttpRequest.BodyPublishers.noBody():HttpRequest.BodyPublishers.ofString(body));
        return HttpClient.newHttpClient().send(request.build(),HttpResponse.BodyHandlers.ofString());
    }
    private JsonNode call(String method,String path,String token,String body,int expected) throws Exception {
        var response=send(method,path,token,body,Map.of());
        assertThat(response.statusCode()).as(method+" "+path+": "+response.body()).isEqualTo(expected);
        return response.body().isEmpty()?Json.object():Json.read(response.body());
    }
    private final Map<String,String> emails=new HashMap<>();
    private JsonNode register(String prefix) throws Exception {
        String email=prefix+Json.id()+"@example.test";
        var account=call("POST","auth/register",null,"{\"email\":\""+email+"\",\"password\":\"fixture-password\",\"displayName\":\"Pessoa\",\"deviceId\":\"01996300-0000-7000-8000-000000000002\"}",201);
        emails.put(account.path("accountId").asString(),email);return account;
    }
    /** Another session of the same account, as a second device would have. */
    private JsonNode login(JsonNode account) throws Exception {
        return call("POST","auth/login",null,"{\"email\":\""+emails.get(account.path("accountId").asString())+"\",\"password\":\"fixture-password\",\"deviceId\":\"01996300-0000-7000-8000-000000000003\"}",200);
    }
    /** The redirect Google sends to the browser, followed to the app link; returns the app link query. */
    private Map<String,String> callback(String code,String state) throws Exception {
        var request=HttpRequest.newBuilder(URI.create("http://127.0.0.1:"+port+"/api/v1/agenda/google/callback?code="+
            java.net.URLEncoder.encode(code,StandardCharsets.UTF_8)+"&state="+java.net.URLEncoder.encode(state,StandardCharsets.UTF_8))).GET().build();
        var response=HttpClient.newHttpClient().send(request,HttpResponse.BodyHandlers.ofString());
        assertThat(response.statusCode()).as(response.body()).isEqualTo(302);
        String location=response.headers().firstValue("Location").orElseThrow();
        assertThat(location).startsWith("ritmo://agenda/connected?");
        return SimulatedGoogle.query(location);
    }
    private void connect(String token,String email) throws Exception {
        String url=call("POST","agenda/google/connect",token,"{}",200).path("authorizationUrl").asString();
        var link=callback(GOOGLE.consent(url,email,List.of(READONLY)),SimulatedGoogle.query(url).get("state"));
        call("POST","agenda/google/complete",token,Json.object().put("code",link.get("code")).put("state",link.get("state")).toString(),204);
        agenda.awaitRefreshes();
    }
    private List<JsonNode> agendaEntities(String token,boolean agenda) throws Exception {return snapshotOf(token,agenda,"calendarAccount");}
    private List<JsonNode> snapshotCalendars(String token) throws Exception {return snapshotOf(token,true,"calendar");}
    private List<JsonNode> snapshotOf(String token,boolean agenda,String kind) throws Exception {
        var headers=new HashMap<String,String>();headers.put("X-Ritmo-Achievement-Rewards","1");if(agenda) headers.put("X-Ritmo-Agenda","1");
        var manifest=Json.read(send("POST","sync/snapshots",token,"{}",headers).body());
        var page=Json.read(send("GET","sync/snapshots/"+manifest.path("snapshotId").asString()+"?cursor="+manifest.path("firstPageCursor").asString(),token,null,headers).body());
        var found=new ArrayList<JsonNode>();page.path("entities").forEach(e->{if(e.path("kind").asString().equals(kind)) found.add(e.path("value"));});
        return found;
    }
    private List<JsonNode> pulled(String token,String cursor) throws Exception {return pulled(token,cursor,"calendarAccount");}
    private List<JsonNode> pulled(String token,String cursor,String kind) throws Exception {
        var found=new ArrayList<JsonNode>();
        for(var change:pullChanges(token,cursor)) change.path("entities").forEach(e->{if(e.path("kind").asString().equals(kind)) found.add(e.path("value"));});
        return found;
    }
    /** Every envelope after the cursor, page by page; the feed never carries more than 32 entities per revision. */
    private List<JsonNode> pullChanges(String token,String cursor) throws Exception {
        var changes=new ArrayList<JsonNode>();
        for(;;) {
            var response=send("GET","sync/pull?cursor="+cursor,token,null,Map.of("X-Ritmo-Achievement-Rewards","1","X-Ritmo-Agenda","1"));
            assertThat(response.statusCode()).as(response.body()).isEqualTo(200);
            var page=Json.read(response.body());
            page.path("changes").forEach(change->{assertThat(change.path("entities").size()).isLessThanOrEqualTo(32);changes.add(change);});
            cursor=page.path("nextCursor").asString();
            if(!page.path("hasMore").asBoolean()) return changes;
        }
    }
    private final AtomicInteger sequence=new AtomicInteger();
    private JsonNode select(String token,String calendar,boolean selected) throws Exception {
        var operation=Json.object().put("operationId",Json.id()).put("deviceId","01996300-0000-7000-8000-000000000002").put("clientSequence",sequence.incrementAndGet())
            .put("occurredAt","2026-12-16T12:00:00Z");
        operation.set("dependsOn",Json.array());
        operation.set("command",Json.object().put("type","calendar.select").put("calendarId",calendar).put("selected",selected));
        var body=Json.object();body.set("operations",Json.array().add(operation));
        var response=send("POST","sync/push",token,body.toString(),Map.of("Idempotency-Key",Json.id()));
        assertThat(response.statusCode()).as(response.body()).isEqualTo(200);
        agenda.awaitRefreshes();
        return Json.read(response.body()).path("results").get(0);
    }
    private static JsonNode named(List<JsonNode> calendars,String name) {
        return calendars.stream().filter(c->c.path("name").asString().equals(name)).findFirst().orElseThrow();
    }
    private String pullCursor(String token) throws Exception {
        var headers=Map.of("X-Ritmo-Achievement-Rewards","1","X-Ritmo-Agenda","1");
        var manifest=Json.read(send("POST","sync/snapshots",token,"{}",headers).body());
        return Json.read(send("GET","sync/snapshots/"+manifest.path("snapshotId").asString()+"?cursor="+manifest.path("firstPageCursor").asString(),token,null,headers).body()).path("pullCursor").asString();
    }
    private JsonNode stored(String user) throws SQLException {
        try(var connection=DriverManager.getConnection(POSTGRES.getJdbcUrl(),POSTGRES.getUsername(),POSTGRES.getPassword());var statement=connection.createStatement();
            var rows=statement.executeQuery("select coalesce(jsonb_agg(jsonb_build_object('id',id,'email',external_account_id,'token',encode(refresh_token_ciphertext,'escape'),'tokenHex',encode(refresh_token_ciphertext,'hex'),'deleted',deleted_at is not null) order by created_at),'[]') from calendar_accounts where user_id='"+user+"'")) {
            rows.next();return Json.read(rows.getString(1));
        }
    }

    @Test void connectsThroughTheSignedStateAndStreamsTheConnectionWithoutSecrets() throws Exception {
        var account=register("agenda-a");String token=account.path("accessToken").asString(),user=account.path("accountId").asString();
        String cursor=pullCursor(token);
        String url=call("POST","agenda/google/connect",token,"{}",200).path("authorizationUrl").asString();
        var query=SimulatedGoogle.query(url);
        assertThat(url).startsWith(GOOGLE.origin()+"/o/oauth2/v2/auth?");
        assertThat(query).containsEntry("scope",READONLY).containsEntry("access_type","offline").containsEntry("code_challenge_method","S256")
            .containsEntry("redirect_uri","https://api.example.test/api/v1/agenda/google/callback").doesNotContainKey("client_secret");
        // The browser reaches the callback without protocol headers or credentials; the app receives code and state.
        var link=callback(GOOGLE.consent(url,"pessoa@example.test",List.of(READONLY)),query.get("state"));
        assertThat(link.get("state")).isEqualTo(query.get("state"));
        call("POST","agenda/google/complete",token,Json.object().put("code",link.get("code")).put("state",link.get("state")).toString(),204);

        var connection=pulled(token,cursor);
        assertThat(connection).hasSize(1);
        assertThat(connection.getFirst().path("email").asString()).isEqualTo("pessoa@example.test");
        assertThat(connection.getFirst().path("status").asString()).isEqualTo("active");
        assertThat(connection.getFirst().path("scopes").get(0).asString()).isEqualTo(READONLY);
        assertThat(connection.getFirst().toString()).doesNotContain("refresh-secret").doesNotContain("access-");
        assertThat(agendaEntities(token,true)).hasSize(1);
        // Without the Agenda header the stream and the snapshot stay as before.
        assertThat(agendaEntities(token,false)).isEmpty();
        var withoutAgenda=send("GET","sync/pull?cursor="+cursor,token,null,Map.of("X-Ritmo-Achievement-Rewards","1"));
        assertThat(withoutAgenda.body()).doesNotContain("calendarAccount");

        // Q142: only ciphertext is stored, sealed with the current key id.
        var row=stored(user).get(0);
        assertThat(row.path("token").asString()).doesNotContain("refresh-secret");
        assertThat(row.path("tokenHex").asString()).startsWith("02"+"6b32");
    }

    @Test void aStateOfAnotherSessionOrAccountOrTamperedIsRefusedWithoutEffect() throws Exception {
        JsonNode a=register("agenda-state-a"),b=register("agenda-state-b");
        String tokenA=a.path("accessToken").asString(),tokenB=b.path("accessToken").asString();
        String url=call("POST","agenda/google/connect",tokenA,"{}",200).path("authorizationUrl").asString();
        String state=SimulatedGoogle.query(url).get("state");
        String code=GOOGLE.consent(url,"pessoa-a@example.test",List.of(READONLY));
        // Another session of A (another device) cannot complete it either: the state is bound to the session.
        call("POST","agenda/google/complete",login(a).path("accessToken").asString(),Json.object().put("code",code).put("state",state).toString(),400);
        // Another account cannot complete a consent started by A (a link sent to someone else connects nothing).
        call("POST","agenda/google/complete",tokenB,Json.object().put("code",code).put("state",state).toString(),400);
        // A forged signature and a broken shape are refused, also at the callback.
        String forged=state.substring(0,state.indexOf('.')+1)+"AAAA";
        call("POST","agenda/google/complete",tokenA,Json.object().put("code",code).put("state",forged).toString(),400);
        var badCallback=HttpClient.newHttpClient().send(HttpRequest.newBuilder(URI.create("http://127.0.0.1:"+port+"/api/v1/agenda/google/callback?code=x&state="+forged)).GET().build(),HttpResponse.BodyHandlers.ofString());
        assertThat(badCallback.statusCode()).isEqualTo(400);
        assertThat(stored(a.path("accountId").asString())).isEmpty();
        assertThat(stored(b.path("accountId").asString())).isEmpty();
        // A revoked session cannot complete the connection it started.
        call("POST","auth/revoke",null,Json.object().put("revokeToken",a.path("revokeToken").asString()).toString(),204);
        call("POST","agenda/google/complete",tokenA,Json.object().put("code",code).put("state",state).toString(),401);
        assertThat(stored(a.path("accountId").asString())).isEmpty();
    }

    @Test void consentDeniedOrWithoutCalendarAccessConnectsNothing() throws Exception {
        var account=register("agenda-denied");String token=account.path("accessToken").asString();
        String url=call("POST","agenda/google/connect",token,"{}",200).path("authorizationUrl").asString();
        String state=SimulatedGoogle.query(url).get("state");
        var denied=HttpClient.newHttpClient().send(HttpRequest.newBuilder(URI.create("http://127.0.0.1:"+port+"/api/v1/agenda/google/callback?error=access_denied&state="+state)).GET().build(),HttpResponse.BodyHandlers.ofString());
        assertThat(denied.headers().firstValue("Location").orElseThrow()).isEqualTo("ritmo://agenda/connected?error=denied");
        int revokedBefore=GOOGLE.revoked.size();
        String code=GOOGLE.consent(url,"pessoa@example.test",List.of("openid"));
        call("POST","agenda/google/complete",token,Json.object().put("code",code).put("state",state).toString(),400);
        assertThat(GOOGLE.revoked).hasSize(revokedBefore+1);
        assertThat(stored(account.path("accountId").asString())).isEmpty();
    }

    @Test void disconnectRevokesAtGoogleForgetsTheTokenAndReconnectionStartsANewConnection() throws Exception {
        var account=register("agenda-disconnect");String token=account.path("accessToken").asString(),user=account.path("accountId").asString();
        connect(token,"pessoa@example.test");
        String cursor=pullCursor(token);
        call("DELETE","agenda/google",token,null,204);
        assertThat(GOOGLE.revoked.getLast()).startsWith("refresh-secret-");
        var removed=pulled(token,cursor);
        assertThat(removed).hasSize(1);
        assertThat(removed.getFirst().path("deletedAt").isString()).isTrue();
        assertThat(agendaEntities(token,true)).isEmpty();
        var row=stored(user).get(0);
        assertThat(row.path("deleted").asBoolean()).isTrue();
        assertThat(row.path("token").isNull()).isTrue();
        // Idempotent.
        call("DELETE","agenda/google",token,null,204);
        // Q334: reconnecting starts over, as a new connection.
        connect(token,"pessoa@example.test");
        var rows=stored(user);
        assertThat(rows).hasSize(2);
        assertThat(rows.get(1).path("id").asString()).isNotEqualTo(rows.get(0).path("id").asString());
        // Q335: one Google account per account. Another Google account replaces the live one, whose token is revoked.
        int revokedBefore=GOOGLE.revoked.size();
        connect(token,"outra@example.test");
        assertThat(GOOGLE.revoked).hasSize(revokedBefore+1);
        var live=agendaEntities(token,true);
        assertThat(live).hasSize(1);
        assertThat(live.getFirst().path("email").asString()).isEqualTo("outra@example.test");
    }

    @Test void anotherAccountNeverSeesOrRemovesTheConnection() throws Exception {
        JsonNode a=register("agenda-leak-a"),b=register("agenda-leak-b");
        String tokenA=a.path("accessToken").asString(),tokenB=b.path("accessToken").asString(),userA=a.path("accountId").asString();
        String cursorB=pullCursor(tokenB);
        connect(tokenA,"pessoa-a@example.test");
        assertThat(agendaEntities(tokenB,true)).isEmpty();
        assertThat(pulled(tokenB,cursorB)).isEmpty();
        call("DELETE","agenda/google",tokenB,null,204);
        assertThat(agendaEntities(tokenA,true)).hasSize(1);
        // RLS: the runtime role sees only the account of the transaction.
        try(var connection=DriverManager.getConnection(POSTGRES.getJdbcUrl(),"ritmo_domain","test-domain")) {
            connection.setAutoCommit(false);
            try(var statement=connection.createStatement()) {
                statement.execute("select set_config('app.user_id','"+b.path("accountId").asString()+"',true)");
                try(var rows=statement.executeQuery("select count(*) from calendar_accounts where user_id='"+userA+"'")) {rows.next();assertThat(rows.getInt(1)).isZero();}
                assertThat(statement.executeUpdate("update calendar_accounts set status='error' where user_id='"+userA+"'")).isZero();
            }
            connection.rollback();
        }
    }

    @Test void connectionImportsTheCalendarsWithOnlyThePrimarySelectedAndTheSelectionFollowsTheLastIntent() throws Exception {
        var account=register("agenda-calendars");String token=account.path("accessToken").asString();
        String email="calendarios-"+Json.id()+"@example.test";
        String before=pullCursor(token);
        connect(token,email);
        var calendars=snapshotCalendars(token);
        assertThat(calendars).hasSize(3);
        // Q138 / REQ-AGD-007: only the primary calendar starts selected; holidays and birthdays do not.
        assertThat(named(calendars,email).path("isSelected").asBoolean()).isTrue();
        assertThat(named(calendars,email).path("isPrimary").asBoolean()).isTrue();
        assertThat(named(calendars,"Feriados no Brasil").path("isSelected").asBoolean()).isFalse();
        assertThat(named(calendars,"Aniversários").path("isSelected").asBoolean()).isFalse();
        assertThat(named(calendars,"Aniversários").path("color").isNull()).isTrue();
        assertThat(pulled(token,before,"calendar")).hasSize(3);

        String holiday=named(calendars,"Feriados no Brasil").path("calendarId").asString();
        String cursor=pullCursor(token);
        var accepted=select(token,holiday,true);
        assertThat(accepted.at("/receipt/status").asString()).isEqualTo("accepted");
        assertThat(accepted.path("projections").get(0).at("/value/isSelected").asBoolean()).isTrue();
        // Q143: LWW by acceptance order.
        select(token,holiday,false);select(token,holiday,true);
        assertThat(named(snapshotCalendars(token),"Feriados no Brasil").path("isSelected").asBoolean()).isTrue();
        assertThat(pulled(token,cursor,"calendar")).hasSize(3);
        // A client without the Agenda never receives a selection made by another device.
        var legacy=send("GET","sync/pull?cursor="+cursor,token,null,Map.of("X-Ritmo-Achievement-Rewards","1"));
        assertThat(legacy.statusCode()).isEqualTo(200);
        assertThat(legacy.body()).doesNotContain("\"calendar\"").doesNotContain(holiday);

        // Google renamed, removed and added calendars; the next import keeps the selection of the ones that remain.
        GOOGLE.extras.put(email,List.of(Json.object().put("id","work@group.calendar.google.com").put("summary","Trabalho")));
        cursor=pullCursor(token);
        connect(token,email);
        calendars=snapshotCalendars(token);
        assertThat(calendars).extracting(c->c.path("name").asString()).containsExactlyInAnyOrder(email,"Feriados no Brasil","Aniversários","Trabalho");
        assertThat(named(calendars,"Feriados no Brasil").path("isSelected").asBoolean()).isTrue();
        assertThat(named(calendars,"Trabalho").path("isSelected").asBoolean()).isFalse();
        GOOGLE.extras.put(email,List.of());
        connect(token,email);
        assertThat(snapshotCalendars(token)).extracting(c->c.path("name").asString()).doesNotContain("Trabalho");
        var removed=pulled(token,cursor,"calendar").stream().filter(c->c.path("name").asString().equals("Trabalho")).toList();
        assertThat(removed.getLast().path("deletedAt").isString()).isTrue();
    }

    @Test void disconnectionRemovesEveryCalendarInEnvelopesOfAtMost32() throws Exception {
        var account=register("agenda-many");String token=account.path("accessToken").asString();
        String email="muitos-"+Json.id()+"@example.test";
        var extra=new ArrayList<JsonNode>();
        for(int n=0;n<40;n++) extra.add(Json.object().put("id","extra-"+n+"@group.calendar.google.com").put("summary","Agenda "+n));
        GOOGLE.extras.put(email,extra);
        String before=pullCursor(token);
        connect(token,email);
        assertThat(pulled(token,before,"calendar")).hasSize(43);
        assertThat(snapshotCalendars(token)).hasSize(43);
        String cursor=pullCursor(token);
        call("DELETE","agenda/google",token,null,204);
        var changes=pullChanges(token,cursor);
        var removed=pulled(token,cursor,"calendar");
        assertThat(removed).hasSize(43).allSatisfy(c->assertThat(c.path("deletedAt").isString()).isTrue());
        // The connection goes last, after all of its calendars.
        assertThat(changes.getLast().path("entities").get(0).path("kind").asString()).isEqualTo("calendarAccount");
        assertThat(snapshotCalendars(token)).isEmpty();
    }

    @Test void anotherAccountCannotSelectOrSeeTheCalendars() throws Exception {
        JsonNode a=register("agenda-cal-a"),b=register("agenda-cal-b");
        String tokenA=a.path("accessToken").asString(),tokenB=b.path("accessToken").asString();
        connect(tokenA,"cal-a-"+Json.id()+"@example.test");
        String calendar=snapshotCalendars(tokenA).stream().filter(c->c.path("isPrimary").asBoolean()).findFirst().orElseThrow().path("calendarId").asString();
        var refused=select(tokenB,calendar,false);
        assertThat(refused.at("/receipt/status").asString()).isEqualTo("rejected");
        assertThat(refused.at("/receipt/error/code").asString()).isEqualTo("resource_inaccessible");
        assertThat(snapshotCalendars(tokenB)).isEmpty();
        assertThat(snapshotCalendars(tokenA).stream().filter(c->c.path("calendarId").asString().equals(calendar)).findFirst().orElseThrow().path("isSelected").asBoolean()).isTrue();
        try(var connection=DriverManager.getConnection(POSTGRES.getJdbcUrl(),"ritmo_domain","test-domain")) {
            connection.setAutoCommit(false);
            try(var statement=connection.createStatement()) {
                statement.execute("select set_config('app.user_id','"+b.path("accountId").asString()+"',true)");
                try(var rows=statement.executeQuery("select count(*) from calendars where user_id='"+a.path("accountId").asString()+"'")) {rows.next();assertThat(rows.getInt(1)).isZero();}
                assertThat(statement.executeUpdate("update calendars set is_selected=false where user_id='"+a.path("accountId").asString()+"'")).isZero();
            }
            connection.rollback();
        }
    }

    @org.springframework.beans.factory.annotation.Autowired dev.ritmo.agenda.Agenda agenda;
    private static final java.time.Duration HOUR=java.time.Duration.ofHours(1);
    private static java.time.Duration days(long n) {return java.time.Duration.ofDays(n);}
    private static tools.jackson.databind.node.ObjectNode timed(String id,String summary,java.time.Instant start,java.time.Instant end) {
        var event=Json.object().put("id",id).put("status","confirmed").put("summary",summary);
        event.set("start",Json.object().put("dateTime",start.toString()).put("timeZone","America/Sao_Paulo"));
        if(end!=null) event.set("end",Json.object().put("dateTime",end.toString()));
        return event;
    }
    private static JsonNode allDay(String id,String summary,java.time.LocalDate start,java.time.LocalDate end) {
        var event=Json.object().put("id",id).put("status","confirmed").put("summary",summary);
        event.set("start",Json.object().put("date",start.toString()));event.set("end",Json.object().put("date",end.toString()));
        return event;
    }
    /** Every page of a fresh snapshot, filtered by kind. */
    private List<JsonNode> snapshotAll(String token,String kind) throws Exception {
        var headers=Map.of("X-Ritmo-Achievement-Rewards","1","X-Ritmo-Agenda","1");
        var manifest=Json.read(send("POST","sync/snapshots",token,"{}",headers).body());
        String cursor=manifest.path("firstPageCursor").asString();var found=new ArrayList<JsonNode>();
        for(;;) {
            var page=Json.read(send("GET","sync/snapshots/"+manifest.path("snapshotId").asString()+"?cursor="+cursor,token,null,headers).body());
            page.path("entities").forEach(e->{if(e.path("kind").asString().equals(kind)) found.add(e.path("value"));});
            if(page.path("nextPageCursor").isNull()||page.path("nextPageCursor").isMissingNode()) return found;
            cursor=page.path("nextPageCursor").asString();
        }
    }
    private static List<String> titles(List<JsonNode> events) {return events.stream().map(e->e.path("title").asString(null)).toList();}
    private static JsonNode titled(List<JsonNode> events,String title) {
        var found=events.stream().filter(e->title.equals(e.path("title").asString(null))).toList();
        assertThat(found).as(title).hasSize(1);return found.getFirst();
    }
    private static void sql(String statement) throws SQLException {
        try(var connection=DriverManager.getConnection(POSTGRES.getJdbcUrl(),POSTGRES.getUsername(),POSTGRES.getPassword());var run=connection.createStatement()) {run.execute(statement);}
    }
    private static String primary(List<JsonNode> calendars) {
        return calendars.stream().filter(c->c.path("isPrimary").asBoolean()).findFirst().orElseThrow().path("calendarId").asString();
    }

    @Test void eventsOfTheSelectedCalendarsArriveInTheWindowAndFollowGoogleIncrementally() throws Exception {
        var account=register("agenda-events");String token=account.path("accessToken").asString(),user=account.path("accountId").asString();
        String email="eventos-"+Json.id()+"@example.test";
        var now=java.time.Instant.now().truncatedTo(java.time.temporal.ChronoUnit.SECONDS);var today=java.time.LocalDate.now(java.time.ZoneOffset.UTC);
        GOOGLE.put(email,timed("daily","Daily",now.plus(HOUR.multipliedBy(2)),now.plus(HOUR.multipliedBy(2)).plusSeconds(1800)));
        // §8.8: three days across today; §8.12: no end; §8.4: an invitation not answered yet.
        GOOGLE.put(email,allDay("trip","Viagem",today.minusDays(1),today.plusDays(2)));
        GOOGLE.put(email,timed("open","Sem fim",now.plus(HOUR.multipliedBy(5)),null));
        var invite=timed("invite","Convite",now.plus(HOUR.multipliedBy(26)),now.plus(HOUR.multipliedBy(27)));
        invite.set("attendees",Json.array().add(Json.object().put("email",email).put("self",true).put("responseStatus","needsAction")));
        GOOGLE.put(email,invite);
        var declined=timed("declined","Recusado",now.plus(HOUR.multipliedBy(30)),now.plus(HOUR.multipliedBy(31)));
        declined.set("attendees",Json.array().add(Json.object().put("email",email).put("self",true).put("responseStatus","declined")));
        GOOGLE.put(email,declined);
        // §8.1: instances of a recurring event, never the rule.
        for(int week=1;week<=3;week++) {
            var instance=timed("weekly_"+week,"Semanal",now.plus(days(7L*week)),now.plus(days(7L*week)).plus(HOUR));
            instance.put("recurringEventId","weekly");GOOGLE.put(email,instance);
        }
        // §8.9: beyond the 90-day window; and an event that ended before the 30 days back.
        GOOGLE.put(email,timed("far","Longe",now.plus(days(120)),now.plus(days(120)).plus(HOUR)));
        GOOGLE.put(email,timed("old","Antigo",now.minus(days(45)),now.minus(days(45)).plus(HOUR)));
        String before=pullCursor(token);
        connect(token,email);agenda.refresh(user);
        String calendar=primary(snapshotCalendars(token));
        var events=snapshotAll(token,"calendarEvent");
        assertThat(titles(events)).containsExactlyInAnyOrder("Daily","Viagem","Sem fim","Convite","Semanal","Semanal","Semanal");
        var daily=titled(events,"Daily");
        assertThat(java.time.Instant.parse(daily.path("startsAt").asString())).isEqualTo(now.plus(HOUR.multipliedBy(2)));
        assertThat(java.time.Instant.parse(daily.path("endsAt").asString())).isEqualTo(now.plus(HOUR.multipliedBy(2)).plusSeconds(1800));
        assertThat(daily.path("allDay").asBoolean()).isFalse();
        assertThat(daily.path("timeZone").asString()).isEqualTo("America/Sao_Paulo");
        assertThat(daily.path("status").asString()).isEqualTo("confirmed");
        assertThat(daily.path("calendarId").asString()).isEqualTo(calendar);
        assertThat(daily.path("origin").asString()).isEqualTo("google");
        assertThat(daily.toString()).doesNotContain("\"daily\"");
        var trip=titled(events,"Viagem");
        assertThat(trip.path("allDay").asBoolean()).isTrue();
        assertThat(trip.path("startDate").asString()).isEqualTo(today.minusDays(1).toString());
        assertThat(trip.path("endDate").asString()).isEqualTo(today.plusDays(2).toString());
        assertThat(trip.path("startsAt").isNull()).isTrue();
        assertThat(titled(events,"Sem fim").path("endsAt").isNull()).isTrue();
        assertThat(titled(events,"Convite").path("status").asString()).isEqualTo("tentative");
        assertThat(pulled(token,before,"calendarEvent")).hasSize(7);
        // REQ-AGD-003: a full load bounded by timeMin first, then the sync token.
        assertThat(GOOGLE.requestsOf(email).getFirst()).contains("singleEvents=true").contains("timeMin=").doesNotContain("syncToken");

        String cursor=pullCursor(token);
        GOOGLE.put(email,timed("daily","Daily das 10",now.plus(HOUR.multipliedBy(2)),now.plus(HOUR.multipliedBy(2)).plusSeconds(1800)));
        GOOGLE.cancel(email,"weekly_2");
        GOOGLE.put(email,timed("new","Novo",now.plus(HOUR.multipliedBy(3)),now.plus(HOUR.multipliedBy(4))));
        // Declining the invitation removes it from devices, without content.
        invite.set("attendees",Json.array().add(Json.object().put("email",email).put("self",true).put("responseStatus","declined")));
        GOOGLE.put(email,invite);
        agenda.refresh(user);
        assertThat(GOOGLE.requestsOf(email).getLast()).contains("syncToken=v").doesNotContain("timeMin");
        var changed=pulled(token,cursor,"calendarEvent");
        assertThat(changed.stream().filter(e->e.path("deletedAt").isString()).toList()).singleElement()
            .satisfies(e->assertThat(e.path("title").isNull()).isTrue());
        changed=changed.stream().filter(e->e.path("deletedAt").isNull()).toList();
        assertThat(titles(changed)).containsExactlyInAnyOrder("Daily das 10","Semanal","Novo");
        // §8.1/§8.3: only that instance is cancelled; it stays, struck, with the moment it was cancelled.
        var cancelled=changed.stream().filter(e->"Semanal".equals(e.path("title").asString(null))).findFirst().orElseThrow();
        assertThat(cancelled.path("status").asString()).isEqualTo("cancelled");
        assertThat(cancelled.path("cancelledAt").isString()).isTrue();
        events=snapshotAll(token,"calendarEvent");
        assertThat(events.stream().filter(e->"Semanal".equals(e.path("title").asString(null))).map(e->e.path("status").asString()).toList())
            .containsExactlyInAnyOrder("confirmed","cancelled","confirmed");
        // Nothing new at Google publishes nothing.
        cursor=pullCursor(token);agenda.refresh(user);
        assertThat(pullChanges(token,cursor)).isEmpty();
    }

    @Test void aMovedEventIsNotDuplicatedAndAnExpiredTokenOrALostCacheReloadsEverything() throws Exception {
        var account=register("agenda-move");String token=account.path("accessToken").asString(),user=account.path("accountId").asString();
        String email="mover-"+Json.id()+"@example.test",work="work-"+Json.id()+"@group.calendar.google.com";
        GOOGLE.extras.put(email,List.of(Json.object().put("id",work).put("summary","Trabalho")));
        var now=java.time.Instant.now().truncatedTo(java.time.temporal.ChronoUnit.SECONDS);
        GOOGLE.put(email,timed("m1","Reunião",now.plus(HOUR.multipliedBy(4)),now.plus(HOUR.multipliedBy(5))));
        GOOGLE.put(email,timed("keep","Fica",now.plus(days(2)),now.plus(days(2)).plus(HOUR)));
        GOOGLE.put(email,timed("lost","Some",now.plus(days(3)),now.plus(days(3)).plus(HOUR)));
        GOOGLE.put(work,timed("w1","Do trabalho",now.plus(days(1)),now.plus(days(1)).plus(HOUR)));
        connect(token,email);agenda.refresh(user);
        assertThat(titles(snapshotAll(token,"calendarEvent"))).containsExactlyInAnyOrder("Reunião","Fica","Some");
        // Selecting a calendar brings its events without waiting for the next cycle.
        String workId=named(snapshotCalendars(token),"Trabalho").path("calendarId").asString();
        select(token,workId,true);
        for(int attempt=0;attempt<100&&!titles(snapshotAll(token,"calendarEvent")).contains("Do trabalho");attempt++) Thread.sleep(100);
        assertThat(titles(snapshotAll(token,"calendarEvent"))).contains("Do trabalho");

        // §8.2: moved to another calendar, it arrives as a cancellation here and a creation there; never twice.
        GOOGLE.cancel(email,"m1");GOOGLE.put(work,timed("m1","Reunião",now.plus(HOUR.multipliedBy(4)),now.plus(HOUR.multipliedBy(5))));
        agenda.refresh(user);
        var moved=titled(snapshotAll(token,"calendarEvent"),"Reunião");
        assertThat(moved.path("calendarId").asString()).isEqualTo(workId);
        assertThat(moved.path("status").asString()).isEqualTo("confirmed");

        // §8.6: Google invalidates the token (410); a full load removes what is gone and keeps the rest unpublished.
        String cursor=pullCursor(token);
        GOOGLE.expire(email);GOOGLE.forget(email,"lost");
        GOOGLE.put(email,timed("after","Depois do 410",now.plus(days(4)),now.plus(days(4)).plus(HOUR)));
        agenda.refresh(user);
        var requests=GOOGLE.requestsOf(email);
        assertThat(requests.get(requests.size()-2)).contains("syncToken=");
        assertThat(requests.getLast()).contains("timeMin=").doesNotContain("syncToken");
        var changed=pulled(token,cursor,"calendarEvent");
        assertThat(changed).hasSize(2);
        assertThat(changed.stream().filter(e->e.path("deletedAt").isString()).toList()).singleElement()
            .satisfies(e->assertThat(e.path("title").isNull()).isTrue());
        assertThat(titles(changed)).contains("Depois do 410");
        var kept=titles(snapshotAll(token,"calendarEvent"));
        assertThat(kept).containsExactlyInAnyOrder("Reunião","Fica","Do trabalho","Depois do 410");

        // REQ-AGD-017: the server cache is only a cache. Lost with its tokens, the next refresh rebuilds it.
        sql("delete from calendar_events where user_id='"+user+"'");sql("update calendars set sync_token=null where user_id='"+user+"'");
        agenda.refresh(user);
        assertThat(titles(snapshotAll(token,"calendarEvent"))).containsExactlyInAnyOrderElementsOf(kept);
    }

    @Test void theWindowMovesWithTimeAndDisconnectionRemovesEveryEventInEnvelopesOfAtMost32() throws Exception {
        var account=register("agenda-window");String token=account.path("accessToken").asString(),user=account.path("accountId").asString();
        String email="janela-"+Json.id()+"@example.test";
        var now=java.time.Instant.now().truncatedTo(java.time.temporal.ChronoUnit.SECONDS);
        GOOGLE.put(email,timed("later","Daqui a 100 dias",now.plus(days(100)),now.plus(days(100)).plus(HOUR)));
        for(int n=0;n<40;n++) GOOGLE.put(email,timed("e"+n,"Evento "+n,now.plus(days(1)).plus(HOUR.multipliedBy(n)),now.plus(days(1)).plus(HOUR.multipliedBy(n+1))));
        connect(token,email);agenda.refresh(user);
        assertThat(titles(snapshotAll(token,"calendarEvent"))).hasSize(40).doesNotContain("Daqui a 100 dias");
        // Twenty days later, it is 80 days ahead: it enters the feed though Google changed nothing.
        sql("update calendar_events set starts_at=starts_at-interval '20 days',ends_at=ends_at-interval '20 days' where user_id='"+user+"' and title='Daqui a 100 dias'");
        String cursor=pullCursor(token);
        agenda.refresh(user);
        assertThat(titles(pulled(token,cursor,"calendarEvent"))).containsExactly("Daqui a 100 dias");

        cursor=pullCursor(token);
        call("DELETE","agenda/google",token,null,204);
        var removed=pulled(token,cursor,"calendarEvent");
        assertThat(removed).hasSize(41).allSatisfy(e->{
            assertThat(e.path("deletedAt").isString()).isTrue();
            assertThat(e.path("title").isNull()).isTrue();
        });
        assertThat(pullChanges(token,cursor).getLast().path("entities").get(0).path("kind").asString()).isEqualTo("calendarAccount");
        assertThat(snapshotAll(token,"calendarEvent")).isEmpty();
        // REQ-AGD-005a: the content does not stay on the server.
        try(var connection=DriverManager.getConnection(POSTGRES.getJdbcUrl(),POSTGRES.getUsername(),POSTGRES.getPassword());var statement=connection.createStatement();
            var rows=statement.executeQuery("select count(*) from calendar_events where user_id='"+user+"' and (deleted_at is null or title is not null or description is not null or location is not null)")) {
            rows.next();assertThat(rows.getInt(1)).isZero();
        }
    }

    @Test void anotherAccountNeverSeesTheEventsAndAnOldKeyIsReplacedOnUse() throws Exception {
        JsonNode a=register("agenda-ev-a"),b=register("agenda-ev-b");
        String tokenA=a.path("accessToken").asString(),tokenB=b.path("accessToken").asString(),userA=a.path("accountId").asString();
        String email="ev-a-"+Json.id()+"@example.test";
        var now=java.time.Instant.now().truncatedTo(java.time.temporal.ChronoUnit.SECONDS);
        GOOGLE.put(email,timed("private","Consulta médica",now.plus(days(1)),now.plus(days(1)).plus(HOUR)));
        connect(tokenA,email);
        // REQ-AGD-001b (Q142): a token sealed by the previous key still opens and is resealed with the current one.
        sql("update calendar_accounts set refresh_token_ciphertext=decode('"+sealedWithOldKey(userA,GOOGLE.latestRefresh.get(email))+"','hex') where user_id='"+userA+"' and deleted_at is null");
        agenda.refresh(userA);
        assertThat(stored(userA).get(0).path("tokenHex").asString()).startsWith("02"+java.util.HexFormat.of().formatHex("k2".getBytes(StandardCharsets.US_ASCII)));
        assertThat(titles(snapshotAll(tokenA,"calendarEvent"))).containsExactly("Consulta médica");
        assertThat(snapshotAll(tokenB,"calendarEvent")).isEmpty();
        try(var connection=DriverManager.getConnection(POSTGRES.getJdbcUrl(),"ritmo_domain","test-domain")) {
            connection.setAutoCommit(false);
            try(var statement=connection.createStatement()) {
                statement.execute("select set_config('app.user_id','"+b.path("accountId").asString()+"',true)");
                try(var rows=statement.executeQuery("select count(*) from calendar_events where user_id='"+userA+"'")) {rows.next();assertThat(rows.getInt(1)).isZero();}
                assertThat(statement.executeUpdate("update calendar_events set title='x' where user_id='"+userA+"'")).isZero();
            }
            connection.rollback();
        }
    }
    private static String sealedWithOldKey(String user,String token) throws Exception {
        byte[] iv=new byte[12];new java.security.SecureRandom().nextBytes(iv);
        var cipher=javax.crypto.Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(javax.crypto.Cipher.ENCRYPT_MODE,new javax.crypto.spec.SecretKeySpec(OLD_KEY,"AES"),new javax.crypto.spec.GCMParameterSpec(128,iv));
        cipher.updateAAD(user.getBytes(StandardCharsets.US_ASCII));
        byte[] body=cipher.doFinal(token.getBytes(StandardCharsets.UTF_8));
        return java.util.HexFormat.of().formatHex(java.nio.ByteBuffer.allocate(3+iv.length+body.length).put((byte)2).put("k1".getBytes(StandardCharsets.US_ASCII)).put(iv).put(body).array());
    }

    @Test void revocationDisconnectsAnOutageIsRetriedAndReconnectingTheSameAccountKeepsTheSelection() throws Exception {
        var account=register("agenda-revoke");String token=account.path("accessToken").asString(),user=account.path("accountId").asString();
        String email="revogar-"+Json.id()+"@example.test",work="work-"+Json.id()+"@group.calendar.google.com";
        GOOGLE.extras.put(email,List.of(Json.object().put("id",work).put("summary","Trabalho")));
        var now=java.time.Instant.now().truncatedTo(java.time.temporal.ChronoUnit.SECONDS);
        GOOGLE.put(email,timed("r1","Consulta",now.plus(days(1)),now.plus(days(1)).plus(HOUR)));
        GOOGLE.put(work,timed("w1","Planejamento",now.plus(days(2)),now.plus(days(2)).plus(HOUR)));
        connect(token,email);
        String workId=named(snapshotCalendars(token),"Trabalho").path("calendarId").asString();
        select(token,workId,true);agenda.refresh(user);
        assertThat(titles(snapshotAll(token,"calendarEvent"))).containsExactlyInAnyOrder("Consulta","Planejamento");

        // REQ-AGD-005: every cycle renews the access token; expired access tokens do not matter.
        GOOGLE.accessEmails.clear();
        GOOGLE.put(email,timed("r2","Dentista",now.plus(days(3)),now.plus(days(3)).plus(HOUR)));
        agenda.refresh(user);
        assertThat(titles(snapshotAll(token,"calendarEvent"))).contains("Dentista");

        // An outage is not a disconnection: the state is error, the cache stays, the next cycle recovers.
        String cursor=pullCursor(token);
        GOOGLE.unavailable=true;agenda.refresh(user);
        assertThat(agendaEntities(token,true).getFirst().path("status").asString()).isEqualTo("error");
        assertThat(titles(snapshotAll(token,"calendarEvent"))).containsExactlyInAnyOrder("Consulta","Planejamento","Dentista");
        GOOGLE.unavailable=false;agenda.refresh(user);
        assertThat(agendaEntities(token,true).getFirst().path("status").asString()).isEqualTo("active");
        assertThat(pulled(token,cursor).stream().map(a->a.path("status").asString()).toList()).containsExactly("error","active");
        // A refused OAuth client is our fault, not the person's: it must never disconnect anyone.
        GOOGLE.clientRejected=true;agenda.refresh(user);
        assertThat(agendaEntities(token,true).getFirst().path("status").asString()).isEqualTo("error");
        GOOGLE.clientRejected=false;agenda.refresh(user);
        assertThat(agendaEntities(token,true).getFirst().path("status").asString()).isEqualTo("active");

        // §8.5: the person revoked the access at Google (invalid_grant). Never silent: disconnected, and polling stops.
        cursor=pullCursor(token);
        GOOGLE.refreshEmails.remove(GOOGLE.latestRefresh.get(email));
        agenda.refresh(user);
        var disconnected=agendaEntities(token,true).getFirst();
        assertThat(disconnected.path("status").asString()).isEqualTo("disconnected");
        assertThat(disconnected.path("deletedAt").isNull()).isTrue();
        assertThat(pulled(token,cursor)).singleElement().satisfies(a->assertThat(a.path("status").asString()).isEqualTo("disconnected"));
        int renewals=GOOGLE.renewals.get();
        agenda.refresh(user);
        assertThat(GOOGLE.renewals.get()).isEqualTo(renewals);

        // Reconnecting the same Google account keeps the selection and the events, and resumes.
        connect(token,email);agenda.refresh(user);
        assertThat(agendaEntities(token,true).getFirst().path("status").asString()).isEqualTo("active");
        assertThat(named(snapshotCalendars(token),"Trabalho").path("isSelected").asBoolean()).isTrue();
        assertThat(named(snapshotCalendars(token),"Trabalho").path("calendarId").asString()).isEqualTo(workId);
        assertThat(titles(snapshotAll(token,"calendarEvent"))).containsExactlyInAnyOrder("Consulta","Planejamento","Dentista");
    }
}
