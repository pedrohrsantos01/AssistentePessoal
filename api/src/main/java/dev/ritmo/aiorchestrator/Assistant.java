package dev.ritmo.aiorchestrator;

import dev.ritmo.identity.Identity;
import dev.ritmo.shared.BusinessFailure;
import dev.ritmo.shared.Contract;
import dev.ritmo.shared.Database.TenantTransactions;
import dev.ritmo.shared.Entity;
import dev.ritmo.shared.HttpFailure;
import dev.ritmo.shared.Json;
import dev.ritmo.shared.LogicalDay;
import dev.ritmo.shared.Sql;
import java.time.Clock;
import java.time.LocalDate;
import java.util.List;
import java.util.Objects;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Service;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ObjectNode;

/**
 * The assistant on the server (spec/05, spec/13 §24): status, consent, interpretation with quota and audit, and the
 * outcome reports that arrive by sync. It orchestrates; the domain rules stay in the app's local layer (REQ-IA-002). Every
 * query filters by user_id and runs in a tenant transaction under RLS.
 *
 * <p>Consent and providers (Q184, REQ-IA-023): the consent covers the providers the person saw, the main one and the fallback.
 * It is valid while every effective provider is among them: removing the fallback or swapping the two keeps it. When a new
 * company enters, the first read that notices it (status or interpret) clears the consent and publishes the profile, so the
 * profile converges without a sweep over every account at start-up.
 */
@Service
public class Assistant {
    private static final Logger LOG=LoggerFactory.getLogger(Assistant.class);
    private final Sql db;private final TenantTransactions transactions;private final Identity identity;
    private final ApplicationEventPublisher events;private final Clock clock;private final AssistantProvider provider;private final Interpreter interpreter;

    Assistant(@Qualifier("domainSql") Sql db,TenantTransactions transactions,Identity identity,Contract contract,ApplicationEventPublisher events,
        Clock clock,AssistantProvider provider) {
        this.db=db;this.transactions=transactions;this.identity=identity;this.events=events;this.clock=clock;this.provider=provider;
        this.interpreter=provider.port().map(port->new Interpreter(port,new AssistantPrompt(),contract,provider.budget)).orElse(null);
    }

    /** REQ-IA-004a: the sync command this module executes. */
    public static boolean handles(String type) {return type.equals("assistantAction.report");}

    // ---------------------------------------------------------------- status and consent

    JsonNode status(String user) {
        return transactions.run(user,()->{
            lock(user);
            var status=Json.object();
            status.set("provider",shown(provider.preset));
            if(provider.fallback==null) status.putNull("fallback"); else status.set("fallback",shown(provider.fallback));
            status.setAll((ObjectNode)consent(user));
            String day=today(user).toString();
            int used=db.rows("select to_jsonb(requests_count) from ai_usage_quota where user_id=?::uuid and period_day_key=?::date",user,day)
                .stream().findFirst().map(JsonNode::asInt).orElse(0);
            status.set("quota",Json.object().put("dayKey",day).put("limit",provider.dailyQuota).put("used",Math.min(used,provider.dailyQuota)));
            status.put("available",provider.port().isPresent()&&used<provider.dailyQuota);
            return status;
        });
    }
    private static ObjectNode shown(ProviderPreset preset) {
        return Json.object().put("id",preset.id()).put("label",preset.label()).put("country",preset.country());
    }
    /** Q185: grant names the providers the person saw; another effective pair is 409 without recording anything. */
    JsonNode consents(String user,JsonNode body) {
        var ai=body.path("ai");boolean granted=ai.path("granted").asBoolean();
        String fallback=provider.fallback==null?null:provider.fallback.id();
        if(granted&&!(ai.path("provider").asString().equals(provider.preset.id())&&Objects.equals(ai.path("fallback").asString(null),fallback))) throw new HttpFailure(409,"ai_provider_changed");
        return transactions.run(user,()->{
            lock(user);
            var current=identity.aiConsentProviders(user);
            // Granting again to the same providers keeps the first record; revoking twice changes nothing.
            if(granted&&!current.containsAll(provider.recipients())) change(user,provider.preset.id(),fallback);
            else if(!granted&&!current.isEmpty()) change(user,null,null);
            return identity.aiConsent(user);
        });
    }
    /** The recorded consent, cleared first when it does not cover every effective provider (Q184, REQ-IA-023). */
    private JsonNode consent(String user) {
        var recorded=identity.aiConsentProviders(user);
        if(!recorded.isEmpty()&&!recorded.containsAll(provider.recipients())) change(user,null,null);
        return identity.aiConsent(user);
    }
    private void change(String user,String consentProvider,String consentFallback) {
        events.publishEvent(new AssistantChange(user,revision->{identity.setAiConsent(user,consentProvider,consentFallback,revision);return identity.projections(user);}));
    }
    /** Takes the account lock of the feed (account row, then sync state) before reading; consumes no revision. */
    private void lock(String user) {events.publishEvent(new AssistantChange(user,revision->List.<Entity>of()));}
    private LocalDate today(String user) {
        return LogicalDay.of(clock.instant(),identity.projections(user).getFirst().value().path("timeContext"));
    }

    // ---------------------------------------------------------------- interpretation

    JsonNode interpret(String user,String requestId,JsonNode body) {
        String hash=Json.canonicalHash(body);
        var stored=transactions.run(user,()->stored(user,requestId));
        if(!stored.isEmpty()) return replay(stored.getFirst(),hash);
        if(interpreter==null) throw new HttpFailure(503,"ai_unavailable");
        // Committed on its own: a consent cleared for a changed provider stays cleared after the 403.
        boolean consented=transactions.run(user,()->{lock(user);return consent(user).path("aiConsentProvider").isString();});
        if(!consented) throw new HttpFailure(403,"ai_consent_required");
        // Q156/Q182: one request of the logical day is reserved before the model runs; a failure of the model still counts.
        String day=transactions.run(user,()->{
            String key=today(user).toString();
            return db.rows("""
                insert into ai_usage_quota(user_id,period_day_key,requests_count,tokens_total,updated_at) values(?::uuid,?::date,1,0,now())
                on conflict(user_id,period_day_key) do update set requests_count=ai_usage_quota.requests_count+1,updated_at=now()
                where ai_usage_quota.requests_count<?::int returning to_jsonb(requests_count)
                """,user,key,Integer.toString(provider.dailyQuota)).isEmpty()?null:key;
        });
        if(day==null) throw new HttpFailure(429,"ai_quota_exceeded");
        Interpreter.Outcome outcome;
        try {outcome=interpreter.interpret(requestId,body);}
        catch(AssistantModelPort.Failure failure) {
            LOG.warn("assistant_model_failure kind={}",failure.kind);
            transactions.run(user,()->{spent(user,day,failure.usage);return null;});
            throw switch(failure.kind) {
                case TIMEOUT -> new HttpFailure(504,"ai_timeout");
                case INVALID_OUTPUT,REFUSED -> new HttpFailure(502,"ai_invalid_output");
                default -> new HttpFailure(503,"ai_unavailable");
            };
        }
        var result=outcome;
        var response=transactions.run(user,()->{
            for(var row:result.rows()) record(user,requestId,body,row,result);
            spent(user,day,result.usage());
            if(result.response()==null) return null;
            var inserted=db.rows("""
                insert into ai_interpret_requests(user_id,id,payload_hash,response,created_at) values(?::uuid,?::uuid,decode(?,'hex'),?::jsonb,now())
                on conflict do nothing returning to_jsonb(id)
                """,user,requestId,hash,result.response().toString());
            // A concurrent request with the same key finished first: its answer stands.
            return inserted.isEmpty()?replay(stored(user,requestId).getFirst(),hash):result.response();
        });
        if(response==null) {
            LOG.warn("assistant_invalid_output provider={} discarded={}",result.source().provider(),result.rows().size());
            throw new HttpFailure(502,"ai_invalid_output");
        }
        return response;
    }
    private List<JsonNode> stored(String user,String requestId) {
        return db.rows("select jsonb_build_object('hash',encode(payload_hash,'hex'),'response',response) from ai_interpret_requests where user_id=?::uuid and id=?::uuid",user,requestId);
    }
    private static JsonNode replay(JsonNode stored,String hash) {
        if(!stored.path("hash").asString().equals(hash)) throw new HttpFailure(409,"idempotency_key_conflict");
        return stored.path("response");
    }
    private void spent(String user,String day,AssistantModelPort.Usage usage) {
        db.execute("update ai_usage_quota set tokens_total=tokens_total+?::bigint,updated_at=now() where user_id=?::uuid and period_day_key=?::date",
            Long.toString(usage.tokensIn()+usage.tokensOut()),user,day);
    }
    private void record(String user,String requestId,JsonNode body,Interpreter.Row row,Interpreter.Outcome outcome) {
        var usage=outcome.usage();
        db.execute("""
            insert into assistant_actions(user_id,id,conversation_id,proposal_index,input_mode,transcript,tool_name,tool_args,status,error,
             provider,model,tokens_in,tokens_out,latency_ms,created_at,updated_at)
            values(?::uuid,?::uuid,?::uuid,?::smallint,?,?,?,?::jsonb,?,?,?,?,?::int,?::int,?::int,now(),now())
            on conflict do nothing
            """,user,row.id(),requestId,Integer.toString(row.index()),body.path("inputMode").asString(),body.path("text").asString(),row.tool(),
            row.args()==null?null:row.args().toString(),row.status(),row.error(),outcome.source().provider(),AssistantPrompt.VERSION+":"+outcome.source().model(),
            Long.toString(Math.min(usage.tokensIn(),Integer.MAX_VALUE)),Long.toString(Math.min(usage.tokensOut(),Integer.MAX_VALUE)),
            Long.toString(Math.min(usage.latencyMs(),Integer.MAX_VALUE)));
    }

    // ---------------------------------------------------------------- sync and account

    /**
     * REQ-IA-004a / G275: the outcome on the device of a proposal of this account. The last accepted report sets the status
     * and the error; the entity and tapToSavedMs are kept when a later report omits them (a "reverted" after "executed"
     * keeps the timing). An unknown proposal, or one of another account (invisible under RLS), is resource_inaccessible.
     */
    public void report(String user,JsonNode command) {
        String entityType=command.path("entityType").asString(null);
        var updated=db.rows("""
            update assistant_actions set status=?,error=?,
             entity_type=case when ?::text is null then entity_type else ?::text end,
             entity_id=case when ?::text is null then entity_id else ?::uuid end,
             tap_to_saved_ms=coalesce(?::int,tap_to_saved_ms),updated_at=now()
            where user_id=?::uuid and id=?::uuid returning to_jsonb(id)
            """,command.path("outcome").asString(),command.path("error").asString(null),entityType,entityType,entityType,
            command.path("entityId").asString(null),command.path("tapToSavedMs").isNumber()?command.path("tapToSavedMs").asString():null,
            user,command.path("proposalId").asString());
        if(updated.isEmpty()) throw new BusinessFailure("resource_inaccessible");
    }
    /** REQ-CTA-011 (Q350): erases every assistant row of a deleted account, inside the purge's tenant transaction. */
    public void purge(String user) {
        for(String table:List.of("assistant_actions","ai_usage_quota","ai_interpret_requests")) db.execute("delete from "+table+" where user_id=?::uuid",user);
    }
}
