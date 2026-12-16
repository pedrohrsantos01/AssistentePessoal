package dev.ritmo.agenda;
import dev.ritmo.shared.Entity;
import java.util.List;
import java.util.function.Function;

/**
 * A server-originated change of the Agenda, published inside the tenant transaction that makes it. The sync module
 * locks the account, allocates the revision, runs {@code apply} with it and records the returned entities in the feed.
 */
public record AgendaChange(String user,Function<String,List<Entity>> apply) {}
