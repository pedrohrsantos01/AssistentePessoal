package dev.ritmo.tasks.domain;

import java.text.Normalizer;
import java.util.regex.Pattern;

/** Task title (REQ-TAR-001, edge case 7): NFC, Unicode White_Space trim, 1–500 code points. */
public final class TaskTitle {
    private TaskTitle() {}
    public static final int MAX=500;
    private static final Pattern EDGES=Pattern.compile("^\\p{IsWhite_Space}+|\\p{IsWhite_Space}+$");

    public record Counter(int length,int remaining,boolean valid) {}

    public static String normalize(String input) {
        return EDGES.matcher(Normalizer.normalize(input,Normalizer.Form.NFC)).replaceAll("");
    }
    public static Counter counter(String input) {
        String normalized=normalize(input);
        int length=normalized.codePointCount(0,normalized.length());
        return new Counter(length,MAX-length,length>=1&&length<=MAX);
    }
}
