package dev.ritmo.identity;
import dev.ritmo.shared.Contract;
import dev.ritmo.shared.Json;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;

/** REQ-CTA-011 (Q169, Q349): deletion of the authenticated account, confirmed by its password and the typed word. */
@RestController
@RequestMapping("/api/v1/account")
class AccountController {
    private final AccountDeletion deletion;private final Contract contract;
    AccountController(AccountDeletion deletion,Contract contract) {this.deletion=deletion;this.contract=contract;}
    @PostMapping("/delete") @ResponseStatus(HttpStatus.NO_CONTENT) void delete(@AuthenticationPrincipal Jwt jwt,@RequestBody String raw) {
        var body=Json.read(raw);contract.validate("AccountDeletionRequest",body);
        deletion.delete(jwt.getSubject(),body.path("password").asString());
    }
}
