package dev.ritmo.identity;
import java.security.SecureRandom;
import java.util.Base64;
import org.springframework.security.crypto.argon2.Argon2PasswordEncoder;

/** Argon2id at the OWASP minimum (m=19 MiB, t=2, p=1); hashes from older parameters still verify. */
final class Passwords {
    static final Argon2PasswordEncoder ENCODER=new Argon2PasswordEncoder(16,32,1,19456,2);
    // Verified when the e-mail has no account, so the response costs the same Argon2 run either way.
    private static final String ABSENT=ENCODER.encode(randomText());
    private Passwords() {}
    static String encode(String password) {return ENCODER.encode(password);}
    /** Runs exactly one Argon2 verification, against the dummy hash when there is no account. */
    static boolean matches(String password,String hashOrNull) {
        boolean known=hashOrNull!=null;
        boolean ok=ENCODER.matches(password,known?hashOrNull:ABSENT);
        return known&&ok;
    }
    static boolean outdated(String hash) {return ENCODER.upgradeEncoding(hash);}
    private static String randomText() {
        byte[] bytes=new byte[32];new SecureRandom().nextBytes(bytes);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }
}
