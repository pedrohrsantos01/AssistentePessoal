package dev.ritmo.aiorchestrator;

import dev.ritmo.aiorchestrator.AssistantModelPort.Failure;
import dev.ritmo.aiorchestrator.AssistantModelPort.FailureKind;
import dev.ritmo.shared.Database.TenantTransactions;
import dev.ritmo.shared.HttpFailure;
import dev.ritmo.shared.Json;
import java.util.List;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import tools.jackson.databind.JsonNode;

/**
 * Ajustes → Assistente, own key (REQ-IA-019, REQ-IA-020; spec/13 §24): read, list models, save and remove, all online. Saving
 * first makes the chosen model call a tool for real; when it fails nothing is written and the error says whether it was the
 * key or the model. Saving and removing change the effective provider, so the consent is checked again in the same transaction.
 */
@Service
class OwnKeySettings {
    private static final Logger LOG=LoggerFactory.getLogger(OwnKeySettings.class);
    /** OpenRouter first: the default of the choice (Q160). */
    private static final List<String> CHOICES=List.of("openrouter","anthropic","openai","deepseek");
    private static final String CHECK="confirm_ready";
    private static final AssistantModelPort.ToolSpec CHECK_TOOL=new AssistantModelPort.ToolSpec(CHECK,"Confirma que o modelo consegue chamar uma ferramenta.",
        Json.read("{\"type\":\"object\",\"properties\":{\"ready\":{\"type\":\"boolean\"}},\"required\":[\"ready\"],\"additionalProperties\":false}"));

    private final OwnKeys keys;private final Assistant assistant;private final AssistantProvider provider;private final ModelCatalog catalog;
    private final ProviderAddress address;private final TenantTransactions transactions;
    OwnKeySettings(OwnKeys keys,Assistant assistant,AssistantProvider provider,ModelCatalog catalog,ProviderAddress address,TenantTransactions transactions) {
        this.keys=keys;this.assistant=assistant;this.provider=provider;this.catalog=catalog;this.address=address;this.transactions=transactions;
    }

    JsonNode state(String user) {return transactions.run(user,()->read(user));}
    private JsonNode read(String user) {
        var state=Json.object().put("available",keys.available());
        var providers=Json.array();
        for(String id:CHOICES) providers.add(Assistant.shown(ProviderPreset.of(id).orElseThrow()));
        state.set("providers",providers);
        keys.find(user).ifPresentOrElse(own->{
            var credential=Json.object().put("model",own.model()).put("keyLast4",own.last4()).put("updatedAt",own.updatedAt());
            credential.set("provider",Assistant.shown(own.preset()));state.set("credential",credential);
        },()->state.putNull("credential"));
        return state;
    }

    JsonNode models(String user,JsonNode body) {
        var use=use(user,body);
        List<ModelCatalog.Model> models;
        try {models=catalog.list(use.preset,address.of(use.preset),use.key,provider.budget);}
        catch(Failure failure) {throw refused(use.preset,"models",failure);}
        var list=Json.array();
        for(var model:models) list.add(Json.object().put("id",model.id()).put("label",model.label()));
        return Json.object().set("models",list);
    }

    JsonNode save(String user,JsonNode body) {
        var use=use(user,body);String model=body.path("model").asString();
        try {
            keys.call(use.preset,model,use.key,port->{check(port);return null;});
        } catch(Failure failure) {throw refused(use.preset,"test",failure);}
        return transactions.run(user,()->{
            assistant.lock(user);
            if(use.stored==null) keys.save(user,use.preset,model,use.key);
            else if(!keys.changeModel(user,use.stored,model)) throw new HttpFailure(409,"ai_key_required");
            assistant.consent(user);
            return read(user);
        });
    }
    JsonNode remove(String user) {
        return transactions.run(user,()->{
            assistant.lock(user);keys.remove(user);assistant.consent(user);
            return read(user);
        });
    }

    /** The provider and the key of a request: the key just typed, or the stored one of the same provider (then stored is set). */
    private static final class Use {
        final ProviderPreset preset;final String key;final OwnKeys.Stored stored;
        Use(ProviderPreset preset,String key,OwnKeys.Stored stored) {this.preset=preset;this.key=key;this.stored=stored;}
    }
    private Use use(String user,JsonNode body) {
        if(!keys.available()) throw new HttpFailure(503,"ai_key_unavailable");
        String id=body.path("provider").asString();
        if(!CHOICES.contains(id)) throw new HttpFailure(400,"invalid_request");
        var preset=ProviderPreset.of(id).orElseThrow();
        if(body.path("key").isString()) return new Use(preset,body.path("key").asString(),null);
        var stored=transactions.run(user,()->keys.find(user)).filter(own->own.preset().id().equals(id)).orElseThrow(()->new HttpFailure(409,"ai_key_required"));
        String key=keys.open(user,stored);
        // Opening may have sealed the key again: the row to change is the one as it is now, still with the key opened here.
        var current=transactions.run(user,()->keys.find(user)).filter(own->own.preset().id().equals(id)&&keys.open(user,own).equals(key))
            .orElseThrow(()->new HttpFailure(409,"ai_key_required"));
        return new Use(preset,key,current);
    }
    /** REQ-IA-020: a model that answers without calling the tool does not serve the assistant. No data of the person goes. */
    private void check(AssistantModelPort port) {
        var result=port.call(new AssistantModelPort.Request("Isto é um teste de compatibilidade. Responda somente com uma chamada da ferramenta "+CHECK+", com ready igual a true.",
            "Faça o teste agora.",List.of(CHECK_TOOL),provider.budget));
        if(result.calls().stream().noneMatch(call->CHECK.equals(call.name())&&ready(call.arguments()))) throw new Failure(FailureKind.MODEL_UNSUPPORTED,result.usage());
    }
    private static boolean ready(String arguments) {
        try {return Json.read(arguments).path("ready").isBoolean();} catch(RuntimeException unreadable) {return false;}
    }
    private static HttpFailure refused(ProviderPreset preset,String step,Failure failure) {
        LOG.info("assistant_own_key_refused step={} provider={} kind={}",step,preset.id(),failure.kind);
        // In the test, an unreadable or refused answer is also the model's: it could not make the call asked of it.
        return OwnKeys.failure(switch(failure.kind) {case INVALID_OUTPUT,REFUSED -> FailureKind.MODEL_UNSUPPORTED;default -> failure.kind;});
    }
}
