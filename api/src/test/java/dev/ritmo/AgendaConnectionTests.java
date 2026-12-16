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
        final List<String> revoked=new CopyOnWriteArrayList<>();
        final AtomicInteger sequence=new AtomicInteger();
        final HttpServer server;
        SimulatedGoogle() {
            try {server=HttpServer.create(new InetSocketAddress("127.0.0.1",0),0);} catch(IOException e) {throw new ExceptionInInitializerError(e);}
            server.createContext("/token",this::token);
            server.createContext("/revoke",exchange->{revoked.add(form(exchange).get("token"));answer(exchange,200,"{}");});
            // Two pages: the list of the Google account the person consented with (primary id = e-mail).
            server.createContext("/calendar/v3/users/me/calendarList",exchange->{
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
            var form=form(exchange);var grant=codes.remove(form.get("code"));
            if(grant==null||!form.get("client_secret").equals("fixture-client-secret")||!challenge(form.get("code_verifier")).equals(grant.challenge())) {answer(exchange,400,"{\"error\":\"invalid_grant\"}");return;}
            int n=sequence.incrementAndGet();String access="access-"+n;accessEmails.put(access,grant.email());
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
}
