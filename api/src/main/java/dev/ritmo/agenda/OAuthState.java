package dev.ritmo.agenda;
import dev.ritmo.shared.HttpFailure;
import dev.ritmo.shared.Json;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.Clock;
import java.time.Instant;
import java.util.Base64;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;

/**
 * REQ-AGD-001a (Q140): the OAuth state is signed and bound to the account and session that started the connection;
 * it expires in 10 minutes and needs no table. The PKCE verifier is derived from its nonce, so nothing is stored either.
 */
final class OAuthState {
    /** {@code write}: this consent asked for the scope that creates events (REQ-AGD-002a). */
    record Claims(String user,String session,String nonce,boolean write) {}
    private static final Base64.Encoder ENCODE=Base64.getUrlEncoder().withoutPadding();
    private static final long LIFETIME_SECONDS=600;
    private final byte[] key;private final Clock clock;private final SecureRandom random=new SecureRandom();
    OAuthState(byte[] signingKey,Clock clock) {this.key=mac(signingKey,"ritmo.agenda.oauth-state");this.clock=clock;}
    private static byte[] mac(byte[] key,String text) {
        try {
            var mac=Mac.getInstance("HmacSHA256");mac.init(new SecretKeySpec(key,"HmacSHA256"));
            return mac.doFinal(text.getBytes(StandardCharsets.UTF_8));
        } catch(GeneralSecurityException e) {throw new IllegalStateException(e);}
    }
    String issue(String user,String session,boolean write) {
        byte[] nonce=new byte[16];random.nextBytes(nonce);
        var payload=Json.object().put("u",user).put("s",session).put("n",ENCODE.encodeToString(nonce))
            .put("e",clock.instant().plusSeconds(LIFETIME_SECONDS).getEpochSecond());
        if(write) payload.put("w",true);
        String body=ENCODE.encodeToString(payload.toString().getBytes(StandardCharsets.UTF_8));
        return body+"."+ENCODE.encodeToString(mac(key,body));
    }
    /** A state with a bad signature, a bad shape or past its expiry is refused without effect. */
    Claims open(String state) {
        if(state==null||state.length()>1024) throw new HttpFailure(400,"invalid_request");
        int dot=state.indexOf('.');
        if(dot<1) throw new HttpFailure(400,"invalid_request");
        String body=state.substring(0,dot);
        byte[] given;
        try {given=Base64.getUrlDecoder().decode(state.substring(dot+1));}
        catch(IllegalArgumentException e) {throw new HttpFailure(400,"invalid_request");}
        if(!MessageDigest.isEqual(given,mac(key,body))) throw new HttpFailure(400,"invalid_request");
        var payload=Json.read(new String(Base64.getUrlDecoder().decode(body),StandardCharsets.UTF_8));
        if(!clock.instant().isBefore(Instant.ofEpochSecond(payload.path("e").asLong()))) throw new HttpFailure(400,"invalid_request");
        return new Claims(payload.path("u").asString(),payload.path("s").asString(),payload.path("n").asString(),payload.path("w").asBoolean(false));
    }
    String verifier(String nonce) {return ENCODE.encodeToString(mac(key,"pkce:"+nonce));}
    static String challenge(String verifier) {
        try {return ENCODE.encodeToString(MessageDigest.getInstance("SHA-256").digest(verifier.getBytes(StandardCharsets.US_ASCII)));}
        catch(GeneralSecurityException e) {throw new IllegalStateException(e);}
    }
}
