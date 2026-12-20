package dev.ritmo.aiorchestrator;

import dev.ritmo.shared.Entity;
import java.util.List;
import java.util.function.Function;

/**
 * A server-originated change of the profile made by the assistant (Q185: the AI consent), published inside the tenant
 * transaction that makes it, as the Agenda does. The sync module locks the account, allocates the revision, runs
 * {@code apply} with it and publishes the returned entities alone in the feed, without receipt. An empty list consumes no
 * revision (used to take the account lock before reading).
 */
public record AssistantChange(String user,Function<String,List<Entity>> apply) {}
