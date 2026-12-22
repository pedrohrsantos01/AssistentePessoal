package dev.ritmo.shared;
import java.util.Base64;
import org.junit.jupiter.api.Test;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** REQ-AGD-001b (Q142) and REQ-IA-019 (Q183): AES-256-GCM, key id prefix, lazy rotation and binding to the account. */
class SecretCipherTests {
    static String key(int fill) {byte[] key=new byte[32];java.util.Arrays.fill(key,(byte)fill);return Base64.getEncoder().encodeToString(key);}
    static final String USER="01996300-0000-7000-8000-000000000001",OTHER="01996300-0000-7000-8000-000000000009";

    @Test void anOldKeyStillOpensAndMarksTheTokenForResealing() {
        var before=new SecretCipher("calendar_token","k1:"+key(1));
        byte[] sealed=before.seal(USER,"refresh-secret");
        var rotated=new SecretCipher("calendar_token","k2:"+key(2)+",k1:"+key(1));
        var opened=rotated.open(USER,sealed);
        assertThat(opened.secret()).isEqualTo("refresh-secret");
        assertThat(opened.stale()).isTrue();
        var resealed=rotated.open(USER,rotated.seal(USER,opened.secret()));
        assertThat(resealed.stale()).isFalse();
        // Without the old key the old token does not open.
        assertThatThrownBy(()->new SecretCipher("calendar_token","k2:"+key(2)).open(USER,sealed)).hasMessage("calendar_token_key_missing");
    }
    @Test void aCiphertextCopiedToAnotherAccountOrAlteredDoesNotOpen() {
        var cipher=new SecretCipher("calendar_token","k1:"+key(1));
        byte[] sealed=cipher.seal(USER,"refresh-secret");
        assertThat(new String(sealed,java.nio.charset.StandardCharsets.ISO_8859_1)).doesNotContain("refresh-secret");
        assertThatThrownBy(()->cipher.open(OTHER,sealed)).hasMessage("calendar_token_unreadable");
        sealed[sealed.length-1]^=1;
        assertThatThrownBy(()->cipher.open(USER,sealed)).hasMessage("calendar_token_unreadable");
    }
    @Test void anEmptyConfigurationLeavesTheAgendaUnavailableAndAShortKeyIsRefused() {
        assertThat(new SecretCipher("calendar_token","").available()).isFalse();
        assertThatThrownBy(()->new SecretCipher("calendar_token","k1:"+Base64.getEncoder().encodeToString(new byte[16]))).hasMessage("calendar_token_key_invalid");
        assertThatThrownBy(()->new SecretCipher("calendar_token","k1:"+key(1)+",k1:"+key(2))).hasMessage("calendar_token_key_invalid");
    }
    @Test void theNamePrefixesTheErrorsAndNothingPrintsTheSecret() {
        var cipher=new SecretCipher("ai_credential","k1:"+key(1));
        assertThat(cipher.open(USER,cipher.seal(USER,"sk-secret")).toString()).doesNotContain("sk-secret");
        assertThatThrownBy(()->cipher.open(OTHER,cipher.seal(USER,"sk-secret"))).hasMessage("ai_credential_unreadable");
        // Two purposes, two keys: what one seals the other does not open.
        assertThatThrownBy(()->new SecretCipher("ai_credential","k1:"+key(2)).open(USER,cipher.seal(USER,"sk-secret"))).hasMessage("ai_credential_unreadable");
    }
}
