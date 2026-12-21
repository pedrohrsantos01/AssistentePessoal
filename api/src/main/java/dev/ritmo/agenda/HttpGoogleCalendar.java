package dev.ritmo.agenda;
import dev.ritmo.shared.Json;
import java.io.IOException;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.time.format.DateTimeParseException;
import java.time.temporal.ChronoUnit;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;

/** OAuth and Calendar API over java.net.http (no Google SDK). Response bodies and tokens are never logged. */
@Component
class HttpGoogleCalendar implements GoogleCalendar {
    static final String SCOPE="https://www.googleapis.com/auth/calendar.readonly";
    /** REQ-AGD-002a (Q194): events of the calendars the person owns, the narrowest scope Google accepts to create one in the primary calendar. */
    static final String WRITE_SCOPE="https://www.googleapis.com/auth/calendar.events.owned";
    private final HttpClient http=HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).followRedirects(HttpClient.Redirect.NEVER).build();
    private final String clientId,clientSecret,redirectUri,authorizationUrl,tokenUrl,revocationUrl,calendarUrl;
    HttpGoogleCalendar(@Value("${ritmo.google.client-id:}") String clientId,@Value("${ritmo.google.client-secret:}") String clientSecret,
        @Value("${ritmo.google.redirect-uri:}") String redirectUri,
        @Value("${ritmo.google.authorization-url:https://accounts.google.com/o/oauth2/v2/auth}") String authorizationUrl,
        @Value("${ritmo.google.token-url:https://oauth2.googleapis.com/token}") String tokenUrl,
        @Value("${ritmo.google.revocation-url:https://oauth2.googleapis.com/revoke}") String revocationUrl,
        @Value("${ritmo.google.calendar-url:https://www.googleapis.com/calendar/v3}") String calendarUrl) {
        this.clientId=clientId;this.clientSecret=clientSecret;this.redirectUri=redirectUri;this.authorizationUrl=authorizationUrl;
        this.tokenUrl=tokenUrl;this.revocationUrl=revocationUrl;this.calendarUrl=calendarUrl;
    }
    @Override public boolean configured() {return !clientId.isBlank()&&!clientSecret.isBlank()&&!redirectUri.isBlank();}
    private static String form(Map<String,String> values) {
        return values.entrySet().stream().map(e->e.getKey()+"="+URLEncoder.encode(e.getValue(),StandardCharsets.UTF_8)).collect(Collectors.joining("&"));
    }
    @Override public String authorizationUrl(String state,String challenge,boolean write,String email) {
        var query=new LinkedHashMap<String,String>();
        query.put("client_id",clientId);query.put("redirect_uri",redirectUri);query.put("response_type","code");
        // REQ-AGD-002: the connection is read-only; the write scope is asked only when the first event is created (002a).
        // Offline access with consent always yields a refresh token.
        query.put("scope",write?SCOPE+" "+WRITE_SCOPE:SCOPE);query.put("access_type","offline");query.put("prompt","consent");
        if(write) query.put("include_granted_scopes","true");
        if(email!=null) query.put("login_hint",email);
        query.put("state",state);query.put("code_challenge",challenge);query.put("code_challenge_method","S256");
        return authorizationUrl+"?"+form(query);
    }
    private HttpResponse<String> send(HttpRequest request) {
        try {return http.send(request,HttpResponse.BodyHandlers.ofString());}
        catch(IOException e) {throw new Failure(false);}
        catch(InterruptedException e) {Thread.currentThread().interrupt();throw new Failure(false);}
    }
    private JsonNode post(String url,Map<String,String> values) {
        var response=send(HttpRequest.newBuilder(URI.create(url)).timeout(Duration.ofSeconds(10))
            .header("Content-Type","application/x-www-form-urlencoded").POST(HttpRequest.BodyPublishers.ofString(form(values))).build());
        if(response.statusCode()>=500||response.statusCode()==429) throw new Failure(false);
        // REQ-AGD-005: only invalid_grant means the grant is gone (revoked, expired or a used code). Any other refusal,
        // such as invalid_client, is this server's configuration and must never disconnect anyone.
        if(response.statusCode()!=200) {
            boolean grant;
            try {grant="invalid_grant".equals(Json.read(response.body()).path("error").asString(""));} catch(RuntimeException e) {grant=false;}
            throw new Failure(grant);
        }
        try {return Json.read(response.body());} catch(RuntimeException e) {throw new Failure(false);}
    }
    @Override public Tokens exchange(String code,String verifier) {
        var values=new LinkedHashMap<String,String>();
        values.put("code",code);values.put("client_id",clientId);values.put("client_secret",clientSecret);
        values.put("redirect_uri",redirectUri);values.put("grant_type","authorization_code");values.put("code_verifier",verifier);
        var body=post(tokenUrl,values);
        String refresh=body.path("refresh_token").asString(null),access=body.path("access_token").asString(null);
        if(refresh==null||access==null) throw new Failure(true);
        // Scopes become a Postgres array literal and a contract field: only plain URL characters, bounded, without repeats.
        List<String> scopes=Arrays.stream(body.path("scope").asString("").split(" ")).filter(s->s.matches("[A-Za-z0-9:/._-]{1,200}")).distinct().limit(20).toList();
        return new Tokens(refresh,access,scopes);
    }
    @Override public List<CalendarEntry> calendars(String accessToken) {
        var entries=new java.util.ArrayList<CalendarEntry>();String page=null;
        // 250 per page; ten pages bound a pathological list.
        for(int count=0;count<10;count++) {
            var response=send(HttpRequest.newBuilder(URI.create(calendarUrl+"/users/me/calendarList?maxResults=250"+(page==null?"":"&pageToken="+URLEncoder.encode(page,StandardCharsets.UTF_8))))
                .timeout(Duration.ofSeconds(10)).header("Authorization","Bearer "+accessToken).GET().build());
            if(response.statusCode()==401||response.statusCode()==403) throw new Failure(true);
            if(response.statusCode()!=200) throw new Failure(false);
            JsonNode body;
            try {body=Json.read(response.body());} catch(RuntimeException e) {throw new Failure(false);}
            for(var item:body.path("items")) {
                String id=item.path("id").asString("");
                if(id.isBlank()||id.length()>1024) continue;
                String name=item.path("summaryOverride").asString(item.path("summary").asString("")).strip();
                if(name.isEmpty()) name=id;
                if(name.codePointCount(0,name.length())>200) name=name.substring(0,name.offsetByCodePoints(0,200));
                String color=item.path("backgroundColor").asString("");
                entries.add(new CalendarEntry(id,name,color.matches("#[0-9A-Fa-f]{6}")?color:null,item.path("primary").asBoolean(false)));
            }
            page=body.path("nextPageToken").asString(null);
            if(page==null) break;
        }
        return entries;
    }
    @Override public String accessToken(String refreshToken) {
        var values=new LinkedHashMap<String,String>();
        values.put("client_id",clientId);values.put("client_secret",clientSecret);
        values.put("refresh_token",refreshToken);values.put("grant_type","refresh_token");
        String access=post(tokenUrl,values).path("access_token").asString(null);
        if(access==null||access.isBlank()) throw new Failure(false);
        return access;
    }
    private static String encode(String value) {return URLEncoder.encode(value,StandardCharsets.UTF_8).replace("+","%20");}
    @Override public EventPage events(String accessToken,String calendarId,String syncToken,Instant since) {
        // singleEvents must be the same in the full load and in every incremental request. timeMin only in the full load.
        String base=calendarUrl+"/calendars/"+encode(calendarId)+"/events?singleEvents=true&maxResults=2500"+
            (syncToken==null?"&timeMin="+encode(since.truncatedTo(ChronoUnit.SECONDS).toString()):"&syncToken="+encode(syncToken));
        var events=new java.util.ArrayList<EventEntry>();String page=null;
        // 2500 per page; forty pages bound a pathological calendar (spec/12 §8.9) without storing a partial load.
        for(int count=0;count<40;count++) {
            var response=send(HttpRequest.newBuilder(URI.create(base+(page==null?"":"&pageToken="+encode(page))))
                .timeout(Duration.ofSeconds(20)).header("Authorization","Bearer "+accessToken).GET().build());
            if(response.statusCode()==410) throw new Expired();
            if(response.statusCode()==401) throw new Failure(true);
            if(response.statusCode()!=200) throw new Failure(false);
            JsonNode body;
            try {body=Json.read(response.body());} catch(RuntimeException e) {throw new Failure(false);}
            String zone=zone(body.path("timeZone").asString(null));
            for(var item:body.path("items")) {var entry=event(item,zone);if(entry!=null) events.add(entry);}
            page=body.path("nextPageToken").asString(null);
            if(page==null) {
                String next=body.path("nextSyncToken").asString(null);
                if(next==null||next.isBlank()||next.length()>2048) throw new Failure(false);
                return new EventPage(events,next,syncToken==null);
            }
        }
        throw new Failure(false);
    }
    private static String zone(String value) {
        if(value==null||value.isBlank()||value.length()>64) return null;
        try {return ZoneId.of(value).getId();} catch(java.time.DateTimeException e) {return null;}
    }
    /** Text of Google bounded to the column: without NUL, stripped, cut at {@code max} code points; empty is absent. */
    private static String text(JsonNode value,int max) {
        String text=value.asString("").replace("\0","").strip();
        if(text.isEmpty()) return null;
        return text.codePointCount(0,text.length())>max?text.substring(0,text.offsetByCodePoints(0,max)):text;
    }
    private static EventEntry event(JsonNode item,String calendarZone) {
        String id=item.path("id").asString("");
        if(id.isBlank()||id.length()>1024) return null;
        String status=item.path("status").asString("confirmed");
        if(status.equals("cancelled")) return new EventEntry(id,true,false,false,null,null,null,null,null,false,null,null);
        var start=item.path("start");var end=item.path("end");
        boolean allDay=!start.has("dateTime");
        Instant starts,ends;
        try {
            if(allDay) {
                if(!start.has("date")) return null;
                starts=LocalDate.parse(start.path("date").asString()).atStartOfDay(ZoneOffset.UTC).toInstant();
                ends=end.has("date")?LocalDate.parse(end.path("date").asString()).atStartOfDay(ZoneOffset.UTC).toInstant():null;
                if(ends==null||!ends.isAfter(starts)) ends=starts.plus(1,ChronoUnit.DAYS);
            } else {
                starts=OffsetDateTime.parse(start.path("dateTime").asString()).toInstant();
                ends=end.has("dateTime")&&!item.path("endTimeUnspecified").asBoolean(false)?OffsetDateTime.parse(end.path("dateTime").asString()).toInstant():null;
                // Spec/12 §8.12: no end (or an end that is not after the start) is estimated as one hour by the app.
                if(ends!=null&&!ends.isAfter(starts)) ends=null;
            }
        } catch(DateTimeParseException e) {return null;}
        boolean tentative=status.equals("tentative"),declined=false;
        for(var attendee:item.path("attendees")) if(attendee.path("self").asBoolean(false)) {
            String reply=attendee.path("responseStatus").asString("");
            if(reply.equals("needsAction")||reply.equals("tentative")) tentative=true;
            if(reply.equals("declined")) declined=true;
        }
        String recurring=item.path("recurringEventId").asString(null);
        if(recurring!=null&&(recurring.isBlank()||recurring.length()>1024)) recurring=null;
        String eventZone=zone(start.path("timeZone").asString(null));
        return new EventEntry(id,false,declined,tentative,text(item.path("summary"),500),text(item.path("description"),8000),text(item.path("location"),1000),
            starts,ends,allDay,allDay?null:eventZone!=null?eventZone:calendarZone,recurring);
    }
    private HttpResponse<String> postJson(String url,String accessToken,JsonNode body) {
        return send(HttpRequest.newBuilder(URI.create(url)).timeout(Duration.ofSeconds(10)).header("Authorization","Bearer "+accessToken)
            .header("Content-Type","application/json").POST(HttpRequest.BodyPublishers.ofString(body.toString())).build());
    }
    @Override public Creation create(String accessToken,String calendarId,NewEvent event) {
        var body=Json.object().put("id",event.id()).put("summary",event.title());
        if(event.location()!=null) body.put("location",event.location());
        body.set("start",moment(event.startsAt(),event.timeZone()));body.set("end",moment(event.endsAt(),event.timeZone()));
        var response=postJson(calendarUrl+"/calendars/"+encode(calendarId)+"/events",accessToken,body);
        int status=response.statusCode();
        // 409: the id exists, so an earlier attempt whose answer was lost did create it.
        if(status/100==2||status==409) return Creation.CREATED;
        if(status==401||status==429||status>=500) throw new Failure(false);
        if(status==403) {
            var reasons=reasons(response.body());
            if(reasons.contains("insufficientPermissions")||reasons.contains("ACCESS_TOKEN_SCOPE_INSUFFICIENT")) return Creation.NO_ACCESS;
            if(reasons.stream().anyMatch(QUOTA::contains)) throw new Failure(false);
        }
        return Creation.REFUSED;
    }
    private static final java.util.Set<String> QUOTA=java.util.Set.of("rateLimitExceeded","userRateLimitExceeded","quotaExceeded");
    private static JsonNode moment(Instant instant,String zone) {
        var moment=Json.object().put("dateTime",instant.toString());
        // Optional for a single event. A device zone outside the IANA list ("GMT-03:00") would make Google refuse it.
        if(zone!=null&&ZoneId.getAvailableZoneIds().contains(zone)) moment.put("timeZone",zone);
        return moment;
    }
    private static java.util.Set<String> reasons(String body) {
        var reasons=new java.util.HashSet<String>();
        try {
            var error=Json.read(body).path("error");
            for(String list:List.of("errors","details")) for(var item:error.path(list)) reasons.add(item.path("reason").asString(""));
        } catch(RuntimeException e) {return java.util.Set.of();}
        return reasons;
    }
    @Override public Channel watch(String accessToken,String calendarId,String channelId,String secret,String address) {
        // No ttl: Google's default (7 days) or its own limit, whichever is shorter; the expiration it answers is what counts.
        var response=postJson(calendarUrl+"/calendars/"+encode(calendarId)+"/events/watch",accessToken,
            Json.object().put("id",channelId).put("type","web_hook").put("address",address).put("token",secret));
        if(response.statusCode()>=500||response.statusCode()==429) throw new Failure(false);
        // Refused: a calendar that does not take channels, or an address Google does not accept.
        if(response.statusCode()!=200) throw new Failure(true);
        try {
            var body=Json.read(response.body());
            String resource=body.path("resourceId").asString("");
            long expiration=Long.parseLong(body.path("expiration").asString(""));
            if(resource.isBlank()||resource.length()>1024) throw new Failure(false);
            return new Channel(resource,Instant.ofEpochMilli(expiration));
        } catch(NumberFormatException e) {throw new Failure(false);}
        catch(Failure e) {throw e;}
        catch(RuntimeException e) {throw new Failure(false);}
    }
    @Override public void stop(String accessToken,String channelId,String resourceId) {
        var response=postJson(calendarUrl+"/channels/stop",accessToken,Json.object().put("id",channelId).put("resourceId",resourceId));
        if(response.statusCode()==404||response.statusCode()/100==2) return;
        throw new Failure(response.statusCode()<500&&response.statusCode()!=429);
    }
    @Override public void revoke(String token) {
        var values=new LinkedHashMap<String,String>();values.put("token",token);
        var response=send(HttpRequest.newBuilder(URI.create(revocationUrl)).timeout(Duration.ofSeconds(10))
            .header("Content-Type","application/x-www-form-urlencoded").POST(HttpRequest.BodyPublishers.ofString(form(values))).build());
        // 400 means the token is already invalid at Google: the goal of the revocation is met.
        if(response.statusCode()>=500||response.statusCode()==429) throw new Failure(false);
    }
}
