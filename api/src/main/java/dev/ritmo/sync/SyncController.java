package dev.ritmo.sync;
import dev.ritmo.shared.*;
import org.springframework.web.bind.annotation.*;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import tools.jackson.databind.JsonNode;

@RestController
@RequestMapping("/api/v1/sync")
class SyncController {
    private final Sync sync; private final Contract contract;
    SyncController(Sync sync,Contract contract) {this.sync=sync;this.contract=contract;}
    private static final String REWARDS="X-Ritmo-Achievement-Rewards";
    /** Spec/12: the client stores the Agenda kinds (calendarAccount). */
    private static final String AGENDA="X-Ritmo-Agenda";

    @PostMapping("/push") JsonNode push(@AuthenticationPrincipal Jwt jwt,@RequestHeader("Idempotency-Key") String batch,
        @RequestHeader(name=REWARDS,required=false) String rewards,@RequestBody String raw) {
        JsonNode body=Json.read(raw);contract.validate("PushRequest",body);contract.validate("Id",Json.MAPPER.valueToTree(batch));
        return sync.push(jwt.getSubject(),batch,body,"1".equals(rewards));
    }

    @GetMapping("/pull") JsonNode pull(@AuthenticationPrincipal Jwt jwt,@RequestParam(required=false) String cursor,
        @RequestHeader(name="X-Ritmo-Streak-Protections",required=false) String protections,
        @RequestHeader(name=REWARDS,required=false) String rewards,@RequestHeader(name=AGENDA,required=false) String agenda) {
        return sync.pull(jwt.getSubject(),cursor,500,"1".equals(protections)||"1".equals(rewards),"1".equals(rewards),"1".equals(agenda),true);
    }
    @PostMapping("/snapshots") @ResponseStatus(org.springframework.http.HttpStatus.CREATED)
    JsonNode snapshot(@AuthenticationPrincipal Jwt jwt,@RequestBody String raw,
        @RequestHeader(name="X-Ritmo-Streak-Protections",required=false) String protections,
        @RequestHeader(name=REWARDS,required=false) String rewards,@RequestHeader(name=AGENDA,required=false) String agenda) {
        contract.validate("EmptyRequest",Json.read(raw));return sync.snapshot(jwt.getSubject(),"1".equals(protections)||"1".equals(rewards),"1".equals(rewards),"1".equals(agenda));
    }
    @GetMapping("/snapshots/{snapshotId}") JsonNode page(@AuthenticationPrincipal Jwt jwt,@PathVariable String snapshotId,@RequestParam String cursor,
        @RequestHeader(name="X-Ritmo-Streak-Protections",required=false) String protections,
        @RequestHeader(name=REWARDS,required=false) String rewards,@RequestHeader(name=AGENDA,required=false) String agenda) {
        contract.validate("Id",Json.MAPPER.valueToTree(snapshotId));return sync.snapshotPage(jwt.getSubject(),snapshotId,cursor,"1".equals(protections)||"1".equals(rewards),"1".equals(rewards),"1".equals(agenda));
    }
    @PostMapping("/receipts") JsonNode receipts(@AuthenticationPrincipal Jwt jwt,@RequestBody String raw) {
        var body=Json.read(raw);contract.validate("ReceiptsRequest",body);return sync.receipts(jwt.getSubject(),body);
    }
}
