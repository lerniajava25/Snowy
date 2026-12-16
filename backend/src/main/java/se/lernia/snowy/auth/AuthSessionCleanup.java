package se.lernia.snowy.auth;

import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.util.concurrent.TimeUnit;

@Component
public class AuthSessionCleanup {
    private final AuthSessionRepository sessions;

    public AuthSessionCleanup(AuthSessionRepository sessions) {
        this.sessions = sessions;
    }

    @Scheduled(initialDelay = 15, fixedDelay = 15, timeUnit = TimeUnit.MINUTES)
    public void cleanUp() {
        sessions.deleteExpired();
    }
}
