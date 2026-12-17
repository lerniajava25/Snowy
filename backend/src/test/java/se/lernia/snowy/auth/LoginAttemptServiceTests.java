package se.lernia.snowy.auth;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.dao.DataAccessResourceFailureException;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionStatus;
import org.springframework.transaction.TransactionSystemException;
import org.springframework.web.server.ResponseStatusException;
import se.lernia.snowy.auth.LoginAttemptRepository.Attempt;

import java.time.Clock;
import java.time.Instant;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class LoginAttemptServiceTests {
    private static final Instant NOW = Instant.parse("2026-01-15T10:00:00Z");
    private static final String EMAIL = "sam@example.test";
    private static final String IP = "192.0.2.1";
    private final LoginAttemptRepository repository = mock(LoginAttemptRepository.class);
    private final Clock clock = mock(Clock.class);
    private final PlatformTransactionManager manager = mock(PlatformTransactionManager.class);
    private final TransactionStatus status = mock(TransactionStatus.class);
    private final LoginAttemptService service = new LoginAttemptService(
            repository, LoginAttemptKeyTests.testKey(1), clock, manager);

    @BeforeEach
    void setup() {
        when(manager.getTransaction(any())).thenReturn(status);
        when(repository.normalizeEmail(EMAIL)).thenReturn(EMAIL);
        when(clock.instant()).thenReturn(NOW);
    }

    @Test
    void checksTimeAfterLockAndRoundsUpEvenInTheLastFractionOfASecond() {
        when(repository.lockOrCreate(any())).thenReturn(new Attempt(3, NOW.minusSeconds(1200), NOW.plusNanos(1)));
        var blocked = assertThrows(LoginRateLimitedException.class,
                () -> service.authenticate(EMAIL, IP, () -> fail("Blocked credentials must not be checked")));
        assertEquals(1, blocked.retryAfterSeconds());
        var order = inOrder(repository, clock);
        order.verify(repository).lockOrCreate(any());
        order.verify(clock).instant();
        verify(repository, never()).update(any(), any());
    }

    @Test
    void thirdFailureUsesCompletionTimeAndCommitsBeforeThrowing() {
        when(repository.lockOrCreate(any())).thenReturn(new Attempt(2, NOW.minusSeconds(100), null));
        when(clock.instant()).thenReturn(NOW, NOW.plusSeconds(2));
        var blocked = assertThrows(LoginRateLimitedException.class, () -> service.authenticate(EMAIL, IP, () -> {
            throw new BadCredentialsException("Invalid credentials");
        }));
        assertEquals(900, blocked.retryAfterSeconds());
        var order = inOrder(repository, manager);
        order.verify(repository).update(any(), eq(new Attempt(3, NOW.minusSeconds(100), NOW.plusSeconds(902))));
        order.verify(manager).commit(status);
    }

    @Test
    void unavailableStorageFailsClosedBeforeCheckingCredentials() {
        when(repository.lockOrCreate(any())).thenThrow(new DataAccessResourceFailureException("Unavailable"));
        var error = assertThrows(ResponseStatusException.class,
                () -> service.authenticate(EMAIL, IP, () -> fail("No storage")));
        assertEquals(503, error.getStatusCode().value());
        verify(manager).rollback(status);
    }

    @Test
    void commitFailureDoesNotReturnASuccessfulLogin() {
        when(repository.lockOrCreate(any())).thenReturn(new Attempt(0, null, null));
        doThrow(new TransactionSystemException("Unavailable")).when(manager).commit(status);
        var error = assertThrows(ResponseStatusException.class, () -> service.authenticate(EMAIL, IP,
                () -> new LoginResponse(
                new SessionResponse(java.util.UUID.randomUUID(), "test", "Bearer", NOW.plusSeconds(60), NOW.plusSeconds(600)), "dummy", 600)));
        assertEquals(503, error.getStatusCode().value());
    }
}
