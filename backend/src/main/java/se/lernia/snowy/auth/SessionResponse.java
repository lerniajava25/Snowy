package se.lernia.snowy.auth;

import java.time.Instant;

public record SessionResponse(String accessToken, String tokenType, Instant expiresAt, Instant sessionExpiresAt) {
    @Override
    public String toString() {
        return "SessionResponse[redacted]";
    }
}
