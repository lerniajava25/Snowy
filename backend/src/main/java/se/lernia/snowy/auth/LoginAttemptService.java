package se.lernia.snowy.auth;

import org.springframework.dao.DataAccessException;
import org.springframework.http.HttpStatus;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.TransactionException;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;
import se.lernia.snowy.auth.LoginAttemptRepository.Attempt;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Objects;
import java.util.function.Supplier;

@Service
public class LoginAttemptService {
    private static final int MAX_FAILURES = 3;
    private static final Duration BLOCK_DURATION = Duration.ofMinutes(15);

    private final LoginAttemptRepository attempts;
    private final LoginAttemptKey keys;
    private final Clock clock;
    private final TransactionTemplate transactions;

    LoginAttemptService(LoginAttemptRepository attempts, LoginAttemptKey keys, Clock clock,
                        PlatformTransactionManager manager) {
        this.attempts = attempts;
        this.keys = keys;
        this.clock = clock;
        transactions = new TransactionTemplate(manager);
        transactions.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
    }

    // Invoke only after input validation. The caller supplies a trusted numeric client address.
    public LoginResponse authenticate(String email, String clientIp, Supplier<LoginResponse> authenticate) {
        Outcome outcome;
        try {
            outcome = transactions.execute(status -> {
                byte[] key;
                try {
                    key = keys.derive(attempts.normalizeEmail(email), clientIp);
                } catch (IllegalArgumentException | IllegalStateException unavailable) {
                    throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Login unavailable.");
                }
                Attempt attempt = attempts.lockOrCreate(key);
                Instant now = clock.instant();
                if (attempt.blockedUntil() != null && now.isBefore(attempt.blockedUntil())) {
                    Duration remaining = Duration.between(now, attempt.blockedUntil());
                    long seconds = remaining.toSeconds() + (remaining.getNano() == 0 ? 0 : 1);
                    return new Outcome(null, new LoginRateLimitedException(seconds));
                }

                LoginResponse response;
                try {
                    response = Objects.requireNonNull(authenticate.get());
                } catch (BadCredentialsException failure) {
                    return recordFailure(key, attempt, failure);
                }
                attempts.delete(key);
                return new Outcome(response, null);
            });
        } catch (DataAccessException | TransactionException unavailable) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Login unavailable.", unavailable);
        }
        // Authentication failures must reach the caller only after the counter has committed.
        if (outcome.failure() != null) throw outcome.failure();
        return outcome.response();
    }

    private Outcome recordFailure(byte[] key, Attempt previous, BadCredentialsException failure) {
        Instant now = clock.instant();
        Instant start = previous.windowStartedAt();
        boolean fresh = previous.blockedUntil() != null || start == null
                || !now.isBefore(start.plus(LoginAttemptRepository.OBSERVATION_WINDOW));
        int failures = fresh ? 1 : previous.failedAttempts() + 1;
        Instant until = failures == MAX_FAILURES ? now.plus(BLOCK_DURATION) : null;
        attempts.update(key, new Attempt(failures, fresh ? now : start, until));
        return new Outcome(null, until == null ? failure : new LoginRateLimitedException(BLOCK_DURATION.toSeconds()));
    }

    private record Outcome(LoginResponse response, RuntimeException failure) {}
}
