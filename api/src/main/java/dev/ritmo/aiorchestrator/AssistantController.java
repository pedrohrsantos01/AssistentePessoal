package dev.ritmo.aiorchestrator;

import dev.ritmo.shared.Contract;
import dev.ritmo.shared.Json;
import dev.ritmo.shared.RateLimits;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;
import tools.jackson.databind.JsonNode;

/** spec/13 §24: the assistant's online routes, native bearer only (the web session does not expose them in this slice). */
@RestController
@RequestMapping("/api/v1")
class AssistantController {
    private final Assistant assistant;private final Contract contract;private final RateLimits limits;
    AssistantController(Assistant assistant,Contract contract,RateLimits limits) {this.assistant=assistant;this.contract=contract;this.limits=limits;}

    @GetMapping("/ai/status") JsonNode status(@AuthenticationPrincipal Jwt jwt) {return assistant.status(jwt.getSubject());}

    @PutMapping("/me/consents") JsonNode consents(@AuthenticationPrincipal Jwt jwt,@RequestBody String raw) {
        var body=Json.read(raw);contract.validate("ConsentsRequest",body);
        return assistant.consents(jwt.getSubject(),body);
    }

    @PostMapping("/ai/interpret") JsonNode interpret(@AuthenticationPrincipal Jwt jwt,@RequestHeader("Idempotency-Key") String requestId,@RequestBody String raw) {
        // REQ-IA-015 (Q161): the abuse limit applies to every request, replays included, before anything else.
        limits.checkAssistant(jwt.getSubject());
        var body=Json.read(raw);contract.validate("AiInterpretRequest",body);contract.validate("Id",Json.MAPPER.valueToTree(requestId));
        return assistant.interpret(jwt.getSubject(),requestId,body);
    }
}
