package dev.ritmo;

import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import dev.ritmo.shared.Json;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.net.URI;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.Base64;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.atomic.AtomicInteger;
import tools.jackson.databind.JsonNode;

/**
 * Google simulated for the Agenda slice (REQ-AGD-005b, Q332): OAuth with PKCE, the token endpoint, revocation and the
 * Calendar API pieces the server reads, push channels included. The automatic tests consent through {@link #consent}; the Android journey uses
 * the HTML consent page in the emulator's browser and the {@code /__control} endpoints, so its driver changes what this
 * Google holds while the journey runs. Test fixture only: never deployed.
 */
final class SimulatedGoogle {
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
    /** An open push channel (REQ-AGD-004): what the server asked for and what this Google answered. */
    record Channel(String calendar,String email,String id,String token,String address,String resourceId,long expiration) {}
    /** Channels open now, by id; {@link #stopped} keeps the ids the server closed. */
    final Map<String,Channel> channels=new ConcurrentHashMap<>();
    final List<String> stopped=new CopyOnWriteArrayList<>();
    final AtomicInteger watches=new AtomicInteger();
    /** Calendars that take no channel (Google answers 400, as for some subscribed calendars). */
    final java.util.Set<String> unwatchable=ConcurrentHashMap.newKeySet();
    volatile java.time.Duration channelTtl=java.time.Duration.ofDays(7);
    List<Channel> channelsOf(String calendar) {return channels.values().stream().filter(c->c.calendar().equals(calendar)).toList();}
    static String resourceOf(String calendar) {return "resource-"+Base64.getUrlEncoder().withoutPadding().encodeToString(calendar.getBytes(StandardCharsets.UTF_8));}
    private void watch(HttpExchange exchange,String calendar,String email) throws IOException {
        watches.incrementAndGet();
        var body=Json.read(new String(exchange.getRequestBody().readAllBytes(),StandardCharsets.UTF_8));
        if(unwatchable.contains(calendar)) {answer(exchange,400,"{\"error\":{\"errors\":[{\"reason\":\"pushNotSupportedForRequestedResource\"}],\"code\":400}}");return;}
        String id=body.path("id").asString();
        if(!body.path("type").asString().equals("web_hook")||id.isEmpty()||id.length()>64||channels.containsKey(id)) {answer(exchange,400,"{}");return;}
        long expiration=java.time.Instant.now().plus(channelTtl).toEpochMilli();
        var channel=new Channel(calendar,email,id,body.path("token").asString(),body.path("address").asString(),resourceOf(calendar),expiration);
        channels.put(id,channel);
        // Google answers the expiration as a string of milliseconds.
        answer(exchange,200,Json.object().put("kind","api#channel").put("id",id).put("resourceId",channel.resourceId())
            .put("resourceUri","https://www.googleapis.com/calendar/v3/calendars/x/events").put("token",channel.token()).put("expiration",Long.toString(expiration)).toString());
    }
    /** Only the Google account that opened a channel stops it (the same user from the same client). */
    private void stop(HttpExchange exchange) throws IOException {
        String email=accessEmails.get(exchange.getRequestHeaders().getFirst("Authorization").substring(7));
        if(email==null) {answer(exchange,401,"{}");return;}
        var body=Json.read(new String(exchange.getRequestBody().readAllBytes(),StandardCharsets.UTF_8));
        var channel=channels.get(body.path("id").asString());
        if(channel==null||!channel.resourceId().equals(body.path("resourceId").asString())) {answer(exchange,404,"{}");return;}
        if(!channel.email().equals(email)) {answer(exchange,403,"{}");return;}
        channels.remove(channel.id());stopped.add(channel.id());
        exchange.sendResponseHeaders(204,-1);exchange.close();
    }
    /** What each access and refresh token may do; creating an event needs {@code calendar.events.owned} (REQ-AGD-002a). */
    final Map<String,List<String>> accessScopes=new ConcurrentHashMap<>(),refreshScopes=new ConcurrentHashMap<>();
    static final String WRITE="https://www.googleapis.com/auth/calendar.events.owned";
    /** Event creations: out of service, answer lost after creating, or refused with this status and reason. */
    volatile boolean creationUnavailable,creationAnswerLost;
    volatile String creationRefusal;
    /** Every body Google was asked to create, with its calendar. */
    final List<JsonNode> creations=new CopyOnWriteArrayList<>();
    private void create(HttpExchange exchange,String calendar,String access) throws IOException {
        var event=(tools.jackson.databind.node.ObjectNode)Json.read(new String(exchange.getRequestBody().readAllBytes(),StandardCharsets.UTF_8));
        creations.add(Json.object().put("calendar",calendar).set("event",event));
        if(creationUnavailable) {answer(exchange,503,"{}");return;}
        if(!accessScopes.getOrDefault(access,List.of()).contains(WRITE)) {
            answer(exchange,403,"{\"error\":{\"code\":403,\"status\":\"PERMISSION_DENIED\",\"errors\":[{\"domain\":\"global\",\"reason\":\"insufficientPermissions\"}]}}");return;
        }
        if(creationRefusal!=null) {
            var refusal=creationRefusal.split(" ");
            answer(exchange,Integer.parseInt(refusal[0]),"{\"error\":{\"errors\":[{\"reason\":\""+refusal[1]+"\"}]}}");return;
        }
        String id=event.path("id").asString();
        // Google takes ids in base32hex only: a-v and 0-9, 5 to 1024 characters.
        if(!id.matches("[a-v0-9]{5,1024}")) {answer(exchange,400,"{}");return;}
        synchronized(this) {
            var list=events.computeIfAbsent(calendar,k->new Events());
            if(list.items.stream().anyMatch(e->e.path("id").asString().equals(id))) {answer(exchange,409,"{\"error\":{\"code\":409,\"errors\":[{\"reason\":\"duplicate\"}]}}");return;}
            put(calendar,event.put("status","confirmed"));
        }
        if(creationAnswerLost) {answer(exchange,503,"{}");return;}
        answer(exchange,200,event.toString());
    }
    private void events(HttpExchange exchange) throws IOException {
        if(unavailable) {answer(exchange,503,"{}");return;}
        String caller=accessEmails.get(exchange.getRequestHeaders().getFirst("Authorization").substring(7));
        if(caller==null) {answer(exchange,401,"{}");return;}
        String path=exchange.getRequestURI().getRawPath();
        if(path.endsWith("/events/watch")) {
            watch(exchange,URLDecoder.decode(path.substring("/calendar/v3/calendars/".length(),path.length()-"/events/watch".length()),StandardCharsets.UTF_8),caller);
            return;
        }
        String calendar=URLDecoder.decode(path.substring("/calendar/v3/calendars/".length(),path.length()-"/events".length()),StandardCharsets.UTF_8);
        if(exchange.getRequestMethod().equals("POST")) {create(exchange,calendar,exchange.getRequestHeaders().getFirst("Authorization").substring(7));return;}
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
    /** Google's revocation endpoint out of service (503); those attempts are kept apart from {@link #revoked}. */
    volatile boolean revocationUnavailable;
    final List<String> failedRevocations=new CopyOnWriteArrayList<>();
    final AtomicInteger sequence=new AtomicInteger();
    final HttpServer server;
    SimulatedGoogle() {
        try {server=HttpServer.create(new InetSocketAddress("127.0.0.1",0),0);} catch(IOException e) {throw new ExceptionInInitializerError(e);}
        server.createContext("/token",this::token);
        server.createContext("/revoke",exchange->{
            String token=form(exchange).get("token");
            if(revocationUnavailable) {failedRevocations.add(token);answer(exchange,503,"{}");return;}
            revoked.add(token);answer(exchange,200,"{}");
        });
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
        server.createContext("/calendar/v3/channels/stop",this::stop);
        server.createContext("/o/oauth2/v2/auth",this::consentPage);
        server.createContext("/__control/",this::control);
        server.start();
    }
    String origin() {return "http://127.0.0.1:"+server.getAddress().getPort();}

    /** The Google account signed in on the emulator's browser; the consent page grants as this account. */
    volatile String browserAccount;
    /**
     * The consent screen in the browser: "Permitir" grants the requested scopes as {@link #browserAccount} and "Negar"
     * refuses, both returning to {@code redirect_uri} as Google does.
     */
    private void consentPage(HttpExchange exchange) throws IOException {
        String raw=exchange.getRequestURI().getRawQuery();
        var query=decode(raw);
        if(exchange.getRequestURI().getPath().endsWith("/decide")) {
            var original=decode(query.get("request"));
            String back=original.get("redirect_uri")+"?state="+encode(original.get("state"));
            if("allow".equals(query.get("choice"))) {
                String code="4/fixture-code-"+sequence.incrementAndGet();
                codes.put(code,new Grant(original.get("code_challenge"),browserAccount,List.of(original.get("scope").split(" "))));
                back+="&code="+encode(code)+"&scope="+encode(original.get("scope"));
            } else back+="&error=access_denied";
            exchange.getResponseHeaders().add("Location",back);exchange.sendResponseHeaders(302,-1);exchange.close();
            return;
        }
        String decide="/o/oauth2/v2/auth/decide?request="+encode(raw)+"&amp;choice=";
        String page="<!doctype html><html lang=\"pt-BR\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">"+
            "<title>Google simulado</title><style>body{font-family:sans-serif;margin:24px}a{display:block;padding:16px;margin:16px 0;font-size:20px;"+
            "text-align:center;border:2px solid #1a73e8;border-radius:8px;text-decoration:none}</style></head><body>"+
            "<h1>Google simulado</h1><p>Entrar como "+escape(String.valueOf(browserAccount))+"</p>"+
            "<p>O Ritmo quer ver os eventos da sua agenda.</p>"+
            "<a id=\"permitir\" href=\""+decide+"allow\">Permitir</a><a id=\"negar\" href=\""+decide+"deny\">Negar</a></body></html>";
        byte[] bytes=page.getBytes(StandardCharsets.UTF_8);
        exchange.getResponseHeaders().add("Content-Type","text/html; charset=utf-8");
        exchange.sendResponseHeaders(200,bytes.length);exchange.getResponseBody().write(bytes);exchange.close();
    }
    /**
     * What the Android journey's driver changes while it runs (POST, JSON body): the browser account, extra calendars,
     * events, a revocation at Google and an outage.
     */
    private void control(HttpExchange exchange) throws IOException {
        var body=Json.read(new String(exchange.getRequestBody().readAllBytes(),StandardCharsets.UTF_8));
        switch(exchange.getRequestURI().getPath().substring("/__control/".length())) {
            case "account" -> browserAccount=body.path("email").asString();
            case "calendar" -> extras.merge(body.path("email").asString(),List.of(Json.object().put("id",body.path("id").asString())
                .put("summary",body.path("summary").asString())),(a,b)->{var all=new ArrayList<>(a);all.addAll(b);return all;});
            case "event" -> put(body.path("calendarId").asString(),body.path("event"));
            case "revoke" -> {String token=latestRefresh.get(body.path("email").asString());if(token!=null) refreshEmails.remove(token);}
            case "unavailable" -> unavailable=body.path("on").asBoolean();
            default -> {answer(exchange,404,"{}");return;}
        }
        answer(exchange,200,"{}");
    }
    private static String encode(String value) {return java.net.URLEncoder.encode(value,StandardCharsets.UTF_8);}
    private static String escape(String value) {return value.replace("&","&amp;").replace("<","&lt;").replace(">","&gt;").replace("\"","&quot;");}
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
            accessScopes.put(access,refreshScopes.getOrDefault(form.get("refresh_token"),List.of()));
            answer(exchange,200,Json.object().put("access_token",access).put("expires_in",3599).put("token_type","Bearer").toString());
            return;
        }
        var grant=codes.remove(form.get("code"));
        if(grant==null||!form.get("client_secret").equals("fixture-client-secret")||!challenge(form.get("code_verifier")).equals(grant.challenge())) {answer(exchange,400,"{\"error\":\"invalid_grant\"}");return;}
        int n=sequence.incrementAndGet();String access="access-"+n;accessEmails.put(access,grant.email());
        accessScopes.put(access,grant.scopes());refreshScopes.put("refresh-secret-"+n,grant.scopes());refreshEmails.put("refresh-secret-"+n,grant.email());latestRefresh.put(grant.email(),"refresh-secret-"+n);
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
