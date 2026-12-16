package dev.ritmo.agenda;
import java.util.List;

/** REQ-AGD-005b (Q332): the Google boundary. The real adapter speaks HTTP; tests and the journey use a simulated Google. */
interface GoogleCalendar {
    record Tokens(String refreshToken,String accessToken,List<String> scopes) {}
    /** {@code rejected}: Google refused the grant (bad or used code, revoked token); otherwise Google could not be reached. */
    final class Failure extends RuntimeException {
        final boolean rejected;
        Failure(boolean rejected) {super(rejected?"google_rejected":"google_unavailable",null,false,false);this.rejected=rejected;}
    }
    boolean configured();
    String authorizationUrl(String state,String challenge);
    Tokens exchange(String code,String verifier);
    /** The id of the primary calendar is the e-mail of the Google account, readable with calendar.readonly alone. */
    String primaryCalendarId(String accessToken);
    void revoke(String token);
}
