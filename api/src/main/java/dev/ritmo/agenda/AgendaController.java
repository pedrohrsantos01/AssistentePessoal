package dev.ritmo.agenda;
import dev.ritmo.shared.Contract;
import dev.ritmo.shared.HttpFailure;
import dev.ritmo.shared.Json;
import java.net.URI;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;
import tools.jackson.databind.JsonNode;

/** REQ-AGD-001a (Q140): online endpoints. Tokens never travel through the sync push (spec/06 §9). */
@RestController
@RequestMapping("/api/v1/agenda/google")
class AgendaController {
    static final String APP_RETURN="ritmo://agenda/connected";
    private final Agenda agenda;private final Contract contract;
    AgendaController(Agenda agenda,Contract contract) {this.agenda=agenda;this.contract=contract;}
    private static String session(Jwt jwt) {
        String session=jwt.getClaimAsString("sid");
        // Tokens issued before the session claim are renewed by the client after this answer.
        if(session==null) throw new HttpFailure(401,"session_invalid");
        return session;
    }
    @PostMapping("/connect") JsonNode connect(@AuthenticationPrincipal Jwt jwt,@RequestBody String raw) {
        var body=Json.read(raw);contract.validate("CalendarConnectionRequest",body);
        return Json.object().put("authorizationUrl",agenda.connect(jwt.getSubject(),session(jwt),body.path("access").asString("read").equals("write")));
    }
    /** Google returns here through the browser; the app receives the code and completes with its session. */
    @GetMapping("/callback") ResponseEntity<Void> callback(@RequestParam(required=false) String code,@RequestParam(required=false) String state,
        @RequestParam(required=false) String error) {
        agenda.checkCallback(state);
        String query;
        if(error!=null) query="error="+(error.equals("access_denied")?"denied":"failed");
        else if(code!=null&&code.length()<=512&&code.chars().allMatch(c->c>32&&c<127))
            query="code="+URLEncoder.encode(code,StandardCharsets.UTF_8)+"&state="+URLEncoder.encode(state,StandardCharsets.UTF_8);
        else throw new HttpFailure(400,"invalid_request");
        return ResponseEntity.status(HttpStatus.FOUND).location(URI.create(APP_RETURN+"?"+query)).header("Cache-Control","no-store").header("Referrer-Policy","no-referrer").build();
    }
    @PostMapping("/complete") @ResponseStatus(HttpStatus.NO_CONTENT) void complete(@AuthenticationPrincipal Jwt jwt,@RequestBody String raw) {
        var body=Json.read(raw);contract.validate("CalendarConnectionCompletion",body);
        agenda.complete(jwt.getSubject(),session(jwt),body.path("code").asString(),body.path("state").asString());
    }
    /**
     * REQ-AGD-004a (Q141): Google's notice that a watched calendar changed, without body or credentials. Only a channel
     * of this server with its own token is accepted; anything else is refused without effect, with the same answer.
     */
    @PostMapping("/notifications") @ResponseStatus(HttpStatus.NO_CONTENT) void notification(
        @RequestHeader(value="X-Goog-Channel-ID",required=false) String channel,@RequestHeader(value="X-Goog-Channel-Token",required=false) String token,
        @RequestHeader(value="X-Goog-Resource-ID",required=false) String resource,@RequestHeader(value="X-Goog-Resource-State",required=false) String state) {
        if(!agenda.notified(channel,token,resource,state)) throw new HttpFailure(404,"resource_inaccessible");
    }
    @DeleteMapping @ResponseStatus(HttpStatus.NO_CONTENT) void disconnect(@AuthenticationPrincipal Jwt jwt) {
        agenda.disconnect(jwt.getSubject());
    }
}
