package se.lernia.snowy.auth;

import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.time.Clock;
import java.util.concurrent.TimeUnit;

@Component
@EnableScheduling
public class LoginAttemptCleanup {
    private final LoginAttemptRepository attempts;
    private final Clock clock;

    public LoginAttemptCleanup(LoginAttemptRepository attempts, Clock clock) {
        this.attempts = attempts;
        this.clock = clock;
    }

    @Scheduled(initialDelay = 5, fixedDelay = 5, timeUnit = TimeUnit.MINUTES)
    public void cleanUp() {
        attempts.deleteExpired(clock.instant());
    }
}
