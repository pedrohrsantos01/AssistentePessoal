package dev.ritmo.agenda;
import java.time.Instant;
import java.util.List;

/** REQ-AGD-005b (Q332): the Google boundary. The real adapter speaks HTTP; tests and the journey use a simulated Google. */
interface GoogleCalendar {
    record Tokens(String refreshToken,String accessToken,List<String> scopes) {}
    /** A calendar of the account's list; the primary one has the e-mail of the Google account as id. */
    record CalendarEntry(String id,String name,String color,boolean primary) {}
    /**
     * One event instance (singleEvents): recurring events arrive as their instances, never as the rule (spec/12 §8.1).
     * A cancelled entry may carry only its id. All-day events have UTC midnights as bounds, the end exclusive; a timed
     * event without an end has {@code endsAt} null (§8.12). {@code tentative}: tentative at Google, or an invitation the person has not accepted (§8.4).
     * {@code declined}: an invitation the person declined, which the Ritmo does not show (Pedro, 16/12/2026).
     */
    record EventEntry(String id,boolean cancelled,boolean declined,boolean tentative,String title,String description,String location,
        Instant startsAt,Instant endsAt,boolean allDay,String timeZone,String recurringEventId) {}
    /** A full load ({@code syncToken} null in the request) or the changes since the token, with the token that follows. */
    record EventPage(List<EventEntry> events,String syncToken,boolean full) {}
    /** REQ-AGD-003: Google invalidated the sync token (410); only a full load recovers. */
    final class Expired extends RuntimeException {Expired() {super("google_sync_token_expired",null,false,false);}}
    /** {@code rejected}: Google refused the grant (bad or used code, revoked token); otherwise Google could not be reached. */
    final class Failure extends RuntimeException {
        final boolean rejected;
        Failure(boolean rejected) {super(rejected?"google_rejected":"google_unavailable",null,false,false);this.rejected=rejected;}
    }
    boolean configured();
    /**
     * The consent address. {@code write}: incremental authorization of the event scope on top of the read-only one
     * (REQ-AGD-002a), for the Google account {@code email} when there is a connection.
     */
    String authorizationUrl(String state,String challenge,boolean write,String email);
    Tokens exchange(String code,String verifier);
    /** The calendar list of the account, readable with calendar.readonly alone (REQ-AGD-006). */
    List<CalendarEntry> calendars(String accessToken);
    /** A short-lived access token from the stored refresh token (REQ-AGD-005). */
    String accessToken(String refreshToken);
    /** REQ-AGD-003: incremental with {@code syncToken}; without it, a full load of the events that end after {@code since}. */
    EventPage events(String accessToken,String calendarId,String syncToken,Instant since);
    /** An event created in the Ritmo (Q194): always timed; the id is the caller's, so a repetition never creates another. */
    record NewEvent(String id,String title,String location,Instant startsAt,Instant endsAt,String timeZone) {}
    /** CREATED also when Google already had the id (409). NO_ACCESS: the grant lacks the write scope. REFUSED: Google will not take this event. */
    enum Creation {CREATED,NO_ACCESS,REFUSED}
    /** Creates the event in one calendar. Google out of reach or over quota is a {@link Failure}: the event may be sent again. */
    Creation create(String accessToken,String calendarId,NewEvent event);
    /** REQ-AGD-004: a push channel opened on the events of one calendar, as Google identifies it and until when it lives. */
    record Channel(String resourceId,Instant expiresAt) {}
    /**
     * REQ-AGD-004/004a: opens a channel that posts to {@code address}, with {@code secret} as the channel token. Google has
     * no renewal: a new channel, with a new id, replaces the old one before it expires.
     */
    Channel watch(String accessToken,String calendarId,String channelId,String secret,String address);
    /** Closes a channel; one Google no longer knows counts as closed. */
    void stop(String accessToken,String channelId,String resourceId);
    void revoke(String token);
}
