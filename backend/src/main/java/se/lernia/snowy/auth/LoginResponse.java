package se.lernia.snowy.auth;

import com.fasterxml.jackson.annotation.JsonIgnore;

// Internal only. The controller serializes exclusively the public SessionResponse.
public record LoginResponse(SessionResponse body, @JsonIgnore String refreshToken, long maxAgeSeconds) {
    @Override
    public String toString() {
        return "LoginResponse[redacted]";
    }
}
