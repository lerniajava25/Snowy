package se.lernia.snowy.auth;

import java.time.Instant;
import java.util.UUID;

public record SessionResponse(UUID sessionId, String accessToken, String tokenType, Instant expiresAt, Instant sessionExpiresAt) {
    @Override
    public String toString() {
        return "SessionResponse[redacted]";
    }
}
