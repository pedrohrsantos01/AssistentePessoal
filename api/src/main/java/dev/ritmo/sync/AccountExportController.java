package dev.ritmo.sync;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;
import tools.jackson.databind.JsonNode;

/** REQ-CTA-012 (Q168): the export, downloaded by the authenticated session and handed to the share sheet by the app. */
@RestController
@RequestMapping("/api/v1/account")
class AccountExportController {
    private final AccountExport export;
    AccountExportController(AccountExport export) {this.export=export;}
    @GetMapping("/export") ResponseEntity<JsonNode> export(@AuthenticationPrincipal Jwt jwt) {
        return ResponseEntity.ok().header("Cache-Control","no-store")
            .header("Content-Disposition","attachment; filename=\""+AccountExport.FORMAT+".json\"").body(export.export(jwt.getSubject()));
    }
}
