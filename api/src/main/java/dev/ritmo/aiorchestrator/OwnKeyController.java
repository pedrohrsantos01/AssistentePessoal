package dev.ritmo.aiorchestrator;

import dev.ritmo.shared.Contract;
import dev.ritmo.shared.Json;
import dev.ritmo.shared.RateLimits;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;
import tools.jackson.databind.JsonNode;

/**
 * spec/13 §24, own key (REQ-IA-019): native bearer only. The key enters in a request body and no answer carries it. What calls
 * the provider spends the assistant's abuse limit (REQ-IA-015).
 */
@RestController
@RequestMapping("/api/v1/ai/credential")
class OwnKeyController {
    private final OwnKeySettings settings;private final Contract contract;private final RateLimits limits;
    OwnKeyController(OwnKeySettings settings,Contract contract,RateLimits limits) {this.settings=settings;this.contract=contract;this.limits=limits;}

    @GetMapping JsonNode state(@AuthenticationPrincipal Jwt jwt) {return settings.state(jwt.getSubject());}
    @PostMapping("/models") JsonNode models(@AuthenticationPrincipal Jwt jwt,@RequestBody String raw) {
        return settings.models(jwt.getSubject(),body(jwt,"AiModelsRequest",raw));
    }
    @PutMapping JsonNode save(@AuthenticationPrincipal Jwt jwt,@RequestBody String raw) {
        return settings.save(jwt.getSubject(),body(jwt,"AiCredentialRequest",raw));
    }
    @DeleteMapping JsonNode remove(@AuthenticationPrincipal Jwt jwt) {return settings.remove(jwt.getSubject());}

    private JsonNode body(Jwt jwt,String schema,String raw) {
        limits.checkAssistant(jwt.getSubject());
        var body=Json.read(raw);contract.validate(schema,body);
        return body;
    }
}
