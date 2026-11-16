package dev.ritmo.shared;
import com.ibm.icu.lang.UCharacter;
import java.text.Normalizer;

/** Uniqueness key of user-named entities (habits.title_key, tags.name_key, Q201): NFKC, full case fold, collapsed spaces. */
public final class TitleKey {
    private TitleKey() {}
    public static String of(String title) {
        return UCharacter.foldCase(Normalizer.normalize(title,Normalizer.Form.NFKC),true).replaceAll("(?U)\\s+"," ").strip();
    }
}
