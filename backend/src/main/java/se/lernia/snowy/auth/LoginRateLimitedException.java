package se.lernia.snowy.auth;

public final class LoginRateLimitedException extends RuntimeException {
    private final long retryAfterSeconds;

    LoginRateLimitedException(long retryAfterSeconds) {
        super("Login temporarily rate limited.");
        this.retryAfterSeconds = retryAfterSeconds;
    }

    public long retryAfterSeconds() {
        return retryAfterSeconds;
    }
}
