package se.lernia.snowy.auth;

import org.springframework.dao.DataAccessException;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionException;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.transaction.support.TransactionTemplate;
import se.lernia.snowy.auth.AuthSessionRepository.Session;

import java.util.Objects;
import java.util.Optional;
import java.util.UUID;
import java.util.function.Function;
import java.util.function.Supplier;

@Service
public class AuthSessionService {
    private final AuthSessionRepository sessions;
    private final RefreshTokenService tokens;
    private final TransactionTemplate transactions;

    public AuthSessionService(AuthSessionRepository sessions, RefreshTokenService tokens,
                              PlatformTransactionManager manager) {
        this.sessions = sessions;
        this.tokens = tokens;
        this.transactions = new TransactionTemplate(manager);
    }

    public record Grant(Session session, String refreshToken) {
        @Override
        public String toString() {
            return "Grant[redacted]";
        }
    }

    // Join the successful login transaction. The caller must not publish the grant until commit.
    @Transactional(propagation = Propagation.MANDATORY, noRollbackFor = BadCredentialsException.class)
    public Grant create(long userId, String verifiedPasswordHash) {
        if (!sessions.lockOwner(userId, Objects.requireNonNull(verifiedPasswordHash))) throw invalid();
        String token = tokens.generate();
        return new Grant(sessions.create(UUID.randomUUID(), userId, tokens.digest(token)), token);
    }

    @Transactional(propagation = Propagation.NEVER)
    public Grant rotate(String token, UUID expectedId) {
        return rotate(token, expectedId, Function.identity());
    }

    // Sign inside the rotation transaction, publish the result only after commit.
    @Transactional(propagation = Propagation.NEVER)
    public <T> T rotate(String token, UUID expectedId, Function<Grant, T> issue) {
        if (!tokens.accepts(token)) throw invalid();
        byte[] digest = tokens.digest(token);
        T grant = committed(() -> {
            Grant rotated = rotateLocked(digest, expectedId);
            return rotated == null ? null : Objects.requireNonNull(issue.apply(rotated));
        });
        // A replay must commit its revocation before the caller sees an authentication failure.
        if (grant == null) throw invalid();
        return grant;
    }

    private Grant rotateLocked(byte[] digest, UUID expectedId) {
        Session candidate = lookup(digest).orElse(null);
        if (candidate == null) return null;
        long userId = candidate.userId();
        UUID id = candidate.id();
        boolean active = sessions.lockOwner(userId, null);
        Session locked = sessions.lock(userId, id).orElse(null);
        if (locked == null) return null;
        // A spent digest identifies its own replay victim independently of the caller's header.
        if (sessions.findUsed(digest).filter(s -> s.id().equals(id)).isPresent()) {
            sessions.revoke(userId, id);
            return null;
        }
        // The rotation UPDATE also requires the current digest to match this locked session.
        if (!locked.id().equals(expectedId) || !active || !live(locked)) return null;
        String next = tokens.generate();
        if (!sessions.rotate(userId, id, digest, tokens.digest(next))) return null;
        return new Grant(sessions.find(id).orElseThrow(), next);
    }

    private Optional<Session> lookup(byte[] digest) {
        return sessions.findCurrent(digest).or(() -> sessions.findUsed(digest));
    }

    private boolean live(Session session) {
        return session.revokedAt() == null && sessions.databaseTime().isBefore(session.expiresAt());
    }

    // Logout also works after a lost rotation response or account deactivation.
    @Transactional(propagation = Propagation.NEVER)
    public void revokeCurrent(String token, UUID expectedId) {
        if (!tokens.accepts(token)) throw invalid();
        byte[] digest = tokens.digest(token);
        boolean confirmed = committed(() -> {
            Session candidate = lookup(digest).orElse(null);
            if (candidate == null || !candidate.id().equals(expectedId)) return false;
            sessions.lockOwner(candidate.userId(), null);
            Session locked = sessions.lock(candidate.userId(), candidate.id()).orElse(null);
            if (locked == null || !locked.id().equals(expectedId)
                    || lookup(digest).filter(s -> s.id().equals(locked.id())).isEmpty()) return false;
            return !live(locked) || sessions.revoke(locked.userId(), locked.id());
        });
        if (!confirmed) throw invalid();
    }

    // Account mutations already hold the user lock. Never go back for an organization lock here.
    @Transactional(propagation = Propagation.MANDATORY)
    public int revokeAll(long userId) {
        return sessions.revokeAll(userId);
    }

    // Enter before mutating credentials. The user lock serializes all session writers.
    @Transactional(propagation = Propagation.MANDATORY)
    public int revokeOthers(long userId, UUID currentId) {
        if (!sessions.lockOwner(userId, null)) throw invalid();
        return revokeOthersForLockedUser(userId, currentId);
    }

    // Password changes already hold the active organization and user locks.
    @Transactional(propagation = Propagation.MANDATORY)
    public int revokeOthersForLockedUser(long userId, UUID currentId) {
        sessions.lockForRevokingOthers(userId, currentId).filter(this::live).orElseThrow(AuthSessionService::invalid);
        return sessions.revokeAllExcept(userId, currentId);
    }

    private static BadCredentialsException invalid() {
        return new BadCredentialsException("Invalid session.");
    }

    private <T> T committed(Supplier<T> operation) {
        Completion completion = new Completion();
        try {
            T result = transactions.execute(status -> {
                TransactionSynchronizationManager.registerSynchronization(completion);
                return operation.get();
            });
            if (completion.status != TransactionSynchronization.STATUS_COMMITTED) {
                throw new Unavailable(completion);
            }
            return result;
        } catch (DataAccessException | TransactionException failure) {
            // Never retry an uncertain rotation or include credentials in a failure.
            throw new Unavailable(completion);
        }
    }

    private static final class Completion implements TransactionSynchronization {
        private int status = STATUS_UNKNOWN;

        @Override
        public void afterCompletion(int status) {
            this.status = status;
        }
    }

    public static final class Unavailable extends RuntimeException {
        private final boolean rollbackConfirmed;

        private Unavailable(Completion completion) {
            super("Session storage unavailable.");
            rollbackConfirmed = completion.status == TransactionSynchronization.STATUS_ROLLED_BACK;
        }

        public boolean rollbackConfirmed() {
            return rollbackConfirmed;
        }
    }
}
