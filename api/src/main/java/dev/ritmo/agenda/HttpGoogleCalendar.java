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
    @Override public String authorizationUrl(String state,String challenge) {
        var query=new LinkedHashMap<String,String>();
        query.put("client_id",clientId);query.put("redirect_uri",redirectUri);query.put("response_type","code");
        // REQ-AGD-002: read-only in this phase. Offline access with consent always yields a refresh token.
        query.put("scope",SCOPE);query.put("access_type","offline");query.put("prompt","consent");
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
        if(response.statusCode()!=200) throw new Failure(true);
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
    @Override public void revoke(String token) {
        var values=new LinkedHashMap<String,String>();values.put("token",token);
        var response=send(HttpRequest.newBuilder(URI.create(revocationUrl)).timeout(Duration.ofSeconds(10))
            .header("Content-Type","application/x-www-form-urlencoded").POST(HttpRequest.BodyPublishers.ofString(form(values))).build());
        // 400 means the token is already invalid at Google: the goal of the revocation is met.
        if(response.statusCode()>=500||response.statusCode()==429) throw new Failure(false);
    }
}
