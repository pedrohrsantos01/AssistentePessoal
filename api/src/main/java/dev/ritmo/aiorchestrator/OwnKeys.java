package dev.ritmo.aiorchestrator;

import dev.ritmo.aiorchestrator.AssistantModelPort.FailureKind;
import dev.ritmo.identity.AccountDeleted;
import dev.ritmo.shared.Database.TenantTransactions;
import dev.ritmo.shared.HttpFailure;
import dev.ritmo.shared.SecretCipher;
import dev.ritmo.shared.Sql;
import java.util.HexFormat;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.Function;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;

/**
 * REQ-IA-019 (Q160, Q183): the person's own provider key, one per account, sealed with RITMO_AI_CREDENTIAL_KEY (never the
 * Agenda's). The key is opened only for the length of one call to the provider and never leaves this class for a response, a
 * log or an error. While an account has one, it is the only provider of that account: no fallback, no server key.
 */
@Component
class OwnKeys {
    private static final Logger LOG=LoggerFactory.getLogger(OwnKeys.class);
    private static final int REMEMBERED_MODELS=1000;
    /** What is stored, with the key still sealed (hex). */
    record Stored(ProviderPreset preset,String model,String last4,String updatedAt,String sealed) {}

    private final Sql db;private final TenantTransactions transactions;private final AssistantProvider provider;private final ProviderAddress address;
    private final SecretCipher cipher;
    /** Models (provider:model) that only answered without the effort and strict-schema options; a hint, lost on restart. */
    private final Set<String> plainModels=ConcurrentHashMap.newKeySet();

    OwnKeys(@Qualifier("domainSql") Sql db,TenantTransactions transactions,AssistantProvider provider,ProviderAddress address,
        @Value("${ritmo.ai.credential-key:}") String credentialKey) {
        this.db=db;this.transactions=transactions;this.provider=provider;this.address=address;
        this.cipher=new SecretCipher("ai_credential",credentialKey);
        LOG.info("assistant own keys available={}",cipher.available());
    }

    /** Without RITMO_AI_CREDENTIAL_KEY no key can be saved; the rest of the assistant works. */
    boolean available() {return cipher.available();}

    // ---- storage, always inside the caller's tenant transaction ----

    Optional<Stored> find(String user) {
        return db.rows("""
            select jsonb_build_object('provider',provider,'model',model,'last4',key_last4,'sealed',encode(key_ciphertext,'hex'),
             'updatedAt',to_char(updated_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')) from ai_provider_credentials where user_id=?::uuid
            """,user).stream().findFirst().map(OwnKeys::stored);
    }
    private static Stored stored(JsonNode row) {
        var preset=ProviderPreset.of(row.path("provider").asString()).orElseThrow(()->new IllegalStateException("ai_credential_provider_unknown"));
        return new Stored(preset,row.path("model").asString(),row.path("last4").asString(),row.path("updatedAt").asString(),row.path("sealed").asString());
    }
    void save(String user,ProviderPreset preset,String model,String key) {
        db.execute("""
            insert into ai_provider_credentials(user_id,provider,model,key_ciphertext,key_last4,created_at,updated_at)
            values(?::uuid,?,?,decode(?,'hex'),?,now(),now())
            on conflict(user_id) do update set provider=excluded.provider,model=excluded.model,key_ciphertext=excluded.key_ciphertext,
             key_last4=excluded.key_last4,updated_at=now()
            """,user,preset.id(),model,HexFormat.of().formatHex(cipher.seal(user,key)),key.substring(key.length()-4));
    }
    /** Another model with the key already stored; false when that key was replaced or removed meanwhile. */
    boolean changeModel(String user,Stored own,String model) {
        return !db.rows("""
            update ai_provider_credentials set model=?,updated_at=now() where user_id=?::uuid and provider=? and key_ciphertext=decode(?,'hex') returning to_jsonb(model)
            """,model,user,own.preset().id(),own.sealed()).isEmpty();
    }
    void remove(String user) {db.execute("delete from ai_provider_credentials where user_id=?::uuid",user);}

    // ---- use ----

    /** False when this server cannot open the stored key (variable removed, key id gone): the person is told, never rerouted. */
    boolean usable(String user,Stored own) {
        try {cipher.open(user,HexFormat.of().parseHex(own.sealed()));return true;}
        catch(IllegalStateException unreadable) {return false;}
    }
    /** The key for one use; a key sealed by an old id is sealed again with the current one (Q142). */
    String open(String user,Stored own) {
        SecretCipher.Opened opened;
        try {opened=cipher.open(user,HexFormat.of().parseHex(own.sealed()));}
        catch(IllegalStateException unreadable) {
            LOG.warn("assistant own key could not be opened: {}",unreadable.getMessage());
            throw new HttpFailure(503,"ai_key_unavailable");
        }
        if(opened.stale()) {
            String resealed=HexFormat.of().formatHex(cipher.seal(user,opened.secret()));
            transactions.run(user,()->{
                db.execute("update ai_provider_credentials set key_ciphertext=decode(?,'hex') where user_id=?::uuid and key_ciphertext=decode(?,'hex')",
                    resealed,user,own.sealed());
                return null;
            });
        }
        return opened.secret();
    }
    /** Runs one request against the person's provider, always at the preset's address; the connections and the key go with it. */
    <T> T call(ProviderPreset preset,String model,String key,Function<AssistantModelPort,T> use) {
        try(var port=new OwnPort(preset,model,key)) {
            return use.apply(new ModelRouter(List.of(new ModelRouter.Endpoint(new AssistantModelPort.Source(preset.id(),model),port)),provider.budget));
        }
    }
    /**
     * The chosen model may be any one, and some refuse the reasoning effort or the strict schemas of the preset with the same
     * 400 as a model without tools. The same model is then asked once more without them, inside the same time budget.
     */
    private final class OwnPort implements AssistantModelPort {
        private final ProviderPreset preset;private final String model,key,name;
        private AssistantModelPort preferred,plain;
        OwnPort(ProviderPreset preset,String model,String key) {this.preset=preset;this.model=model;this.key=key;this.name=preset.id()+":"+model;}
        @Override public Result call(Request request) {
            boolean onlyPlain=preset.effort()==null&&!preset.strictTools();
            if(onlyPlain||plainModels.contains(name)) return plain().call(request);
            long started=System.nanoTime();
            try {return preferred().call(request);}
            catch(Failure failure) {
                var left=request.timeout().minusNanos(System.nanoTime()-started);
                if(failure.kind!=FailureKind.MODEL_UNSUPPORTED||left.toMillis()<ModelRouter.MIN_ATTEMPT_MS) throw failure;
                var result=plain().call(new Request(request.system(),request.user(),request.tools(),left));
                if(plainModels.size()>=REMEMBERED_MODELS) plainModels.clear();
                plainModels.add(name);
                return result;
            }
        }
        private AssistantModelPort preferred() {
            if(preferred==null) preferred=AssistantProvider.adapter(preset,address.of(preset),key,model,preset.effort(),provider.maxTokens,preset.strictTools());
            return preferred;
        }
        private AssistantModelPort plain() {
            if(plain==null) plain=AssistantProvider.adapter(preset,address.of(preset),key,model,null,provider.maxTokens,false);
            return plain;
        }
        @Override public void close() {
            if(preferred!=null) preferred.close();
            if(plain!=null) plain.close();
        }
    }
    /** Spec/05 §6: a failure of the person's own provider, naming what to check in Ajustes; the others are the assistant's usual ones. */
    static HttpFailure failure(FailureKind kind) {
        return switch(kind) {
            case INVALID_KEY -> new HttpFailure(422,"ai_key_rejected");
            case PROVIDER_QUOTA -> new HttpFailure(422,"ai_key_quota");
            case MODEL_UNSUPPORTED -> new HttpFailure(422,"ai_model_unsupported");
            case TIMEOUT -> new HttpFailure(504,"ai_timeout");
            case INVALID_OUTPUT,REFUSED -> new HttpFailure(502,"ai_invalid_output");
            case UNAVAILABLE -> new HttpFailure(503,"ai_unavailable");
        };
    }

    /** REQ-CTA-011 (Q169): the key goes with the deletion of the account, not with the daily purge, which covers a failure here. */
    @EventListener void accountDeleted(AccountDeleted deleted) {
        try {transactions.run(deleted.accountId(),()->{remove(deleted.accountId());return null;});}
        catch(RuntimeException failure) {LOG.warn("own ai key erase of a deleted account failed type={}",failure.getClass().getSimpleName());}
    }
}
