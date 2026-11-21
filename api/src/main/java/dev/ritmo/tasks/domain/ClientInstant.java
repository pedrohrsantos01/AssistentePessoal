package dev.ritmo.tasks.domain;

import java.time.Duration;
import java.time.Instant;
import java.util.Optional;

/**
 * Task instants recorded by the client clock ({@code createdAt}, {@code completedAt}). Q96 refuses them in the future;
 * Q263 (21/11/2026) tolerates a device clock up to {@link #TOLERANCE} ahead of the server acceptance and stores at most
 * the acceptance, so a slightly fast phone does not see the task refused. Beyond the tolerance the instant is refused.
 */
public final class ClientInstant {
    private ClientInstant() {}
    public static final Duration TOLERANCE=Duration.ofMinutes(5);

    /** The instant to store ({@code min(client, acceptedAt)}), or empty when it is more than {@link #TOLERANCE} ahead. */
    public static Optional<Instant> accept(Instant client,Instant acceptedAt) {
        if(client.isAfter(acceptedAt.plus(TOLERANCE))) return Optional.empty();
        return Optional.of(client.isAfter(acceptedAt)?acceptedAt:client);
    }
}
