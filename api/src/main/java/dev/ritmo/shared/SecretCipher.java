package dev.ritmo.shared;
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
 * AES-256-GCM with a key id prefix, for secrets of an account kept at rest: the Google refresh token (REQ-AGD-001b, Q142) and
 * the person's own AI key (REQ-IA-019, Q183), each with its own configuration. The configuration is {@code id:base64[,id:base64...]}; the
 * first key seals, every listed key opens, so an old secret is opened by its own key and resealed with the current one.
 * The account id is the associated data: a ciphertext copied to another account does not open. The name only prefixes the
 * error codes ({@code <name>_unreadable}); no message carries the secret.
 */
public final class SecretCipher {
    private record Key(String id,SecretKeySpec key) {}
    /** The secret, and whether an old key opened it (reseal it then). Never printed. */
    public record Opened(String secret,boolean stale) {
        @Override public String toString() {return "Opened[stale="+stale+"]";}
    }
    private final String name;
    private final List<Key> keys=new ArrayList<>();
    private final SecureRandom random=new SecureRandom();
    public SecretCipher(String name,String configuration) {
        this.name=name;
        if(configuration==null||configuration.isBlank()) return;
        for(String entry:configuration.split(",")) {
            int split=entry.indexOf(':');
            String id=split<0?"":entry.substring(0,split).strip();
            if(!id.matches("[A-Za-z0-9_-]{1,32}")||keys.stream().anyMatch(key->key.id().equals(id))) throw new IllegalArgumentException(name+"_key_invalid");
            byte[] material=Base64.getDecoder().decode(entry.substring(split+1).strip());
            if(material.length!=32) throw new IllegalArgumentException(name+"_key_invalid");
            keys.add(new Key(id,new SecretKeySpec(material,"AES")));
        }
    }
    public boolean available() {return !keys.isEmpty();}
    public byte[] seal(String user,String secret) {
        var key=keys.getFirst();
        byte[] id=key.id().getBytes(StandardCharsets.US_ASCII),iv=new byte[12];random.nextBytes(iv);
        try {
            var cipher=Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE,key.key(),new GCMParameterSpec(128,iv));
            cipher.updateAAD(user.getBytes(StandardCharsets.US_ASCII));
            byte[] sealed=cipher.doFinal(secret.getBytes(StandardCharsets.UTF_8));
            return ByteBuffer.allocate(1+id.length+iv.length+sealed.length).put((byte)id.length).put(id).put(iv).put(sealed).array();
        } catch(GeneralSecurityException e) {throw new IllegalStateException(name+"_seal_failed");}
    }
    public Opened open(String user,byte[] sealed) {
        try {
            var buffer=ByteBuffer.wrap(sealed);
            byte[] id=new byte[buffer.get()];buffer.get(id);
            String keyId=new String(id,StandardCharsets.US_ASCII);
            var key=keys.stream().filter(candidate->candidate.id().equals(keyId)).findFirst().orElseThrow(()->new IllegalStateException(name+"_key_missing"));
            byte[] iv=new byte[12];buffer.get(iv);
            byte[] body=new byte[buffer.remaining()];buffer.get(body);
            var cipher=Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE,key.key(),new GCMParameterSpec(128,iv));
            cipher.updateAAD(user.getBytes(StandardCharsets.US_ASCII));
            return new Opened(new String(cipher.doFinal(body),StandardCharsets.UTF_8),key!=keys.getFirst());
        } catch(GeneralSecurityException|java.nio.BufferUnderflowException|NegativeArraySizeException e) {throw new IllegalStateException(name+"_unreadable");}
    }
}
