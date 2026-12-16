package dev.ritmo.agenda;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.Base64;
import java.util.List;
import javax.crypto.Cipher;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;

/**
 * REQ-AGD-001b (Q142): AES-256-GCM with a key id prefix. The configuration is {@code id:base64[,id:base64...]}; the
 * first key seals, every listed key opens, so an old token is opened by its own key and resealed with the current one.
 * The account id is the associated data: a ciphertext copied to another account does not open.
 */
final class TokenCipher {
    record Key(String id,SecretKeySpec key) {}
    record Opened(String token,boolean stale) {}
    private final List<Key> keys=new ArrayList<>();
    private final SecureRandom random=new SecureRandom();
    TokenCipher(String configuration) {
        if(configuration==null||configuration.isBlank()) return;
        for(String entry:configuration.split(",")) {
            int split=entry.indexOf(':');
            String id=split<0?"":entry.substring(0,split).strip();
            if(!id.matches("[A-Za-z0-9_-]{1,32}")||keys.stream().anyMatch(key->key.id().equals(id))) throw new IllegalArgumentException("calendar_token_key_invalid");
            byte[] material=Base64.getDecoder().decode(entry.substring(split+1).strip());
            if(material.length!=32) throw new IllegalArgumentException("calendar_token_key_invalid");
            keys.add(new Key(id,new SecretKeySpec(material,"AES")));
        }
    }
    boolean available() {return !keys.isEmpty();}
    byte[] seal(String user,String token) {
        var key=keys.getFirst();
        byte[] id=key.id().getBytes(StandardCharsets.US_ASCII),iv=new byte[12];random.nextBytes(iv);
        try {
            var cipher=Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE,key.key(),new GCMParameterSpec(128,iv));
            cipher.updateAAD(user.getBytes(StandardCharsets.US_ASCII));
            byte[] sealed=cipher.doFinal(token.getBytes(StandardCharsets.UTF_8));
            return ByteBuffer.allocate(1+id.length+iv.length+sealed.length).put((byte)id.length).put(id).put(iv).put(sealed).array();
        } catch(GeneralSecurityException e) {throw new IllegalStateException("calendar_token_seal_failed");}
    }
    Opened open(String user,byte[] sealed) {
        try {
            var buffer=ByteBuffer.wrap(sealed);
            byte[] id=new byte[buffer.get()];buffer.get(id);
            String name=new String(id,StandardCharsets.US_ASCII);
            var key=keys.stream().filter(candidate->candidate.id().equals(name)).findFirst().orElseThrow(()->new IllegalStateException("calendar_token_key_missing"));
            byte[] iv=new byte[12];buffer.get(iv);
            byte[] body=new byte[buffer.remaining()];buffer.get(body);
            var cipher=Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE,key.key(),new GCMParameterSpec(128,iv));
            cipher.updateAAD(user.getBytes(StandardCharsets.US_ASCII));
            return new Opened(new String(cipher.doFinal(body),StandardCharsets.UTF_8),key!=keys.getFirst());
        } catch(GeneralSecurityException|java.nio.BufferUnderflowException|NegativeArraySizeException e) {throw new IllegalStateException("calendar_token_unreadable");}
    }
}
