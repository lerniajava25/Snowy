package se.lernia.snowy.auth;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;
import se.lernia.snowy.image.ImageContent;
import se.lernia.snowy.image.ImageStorageException;
import se.lernia.snowy.image.ImageStorageService;
import se.lernia.snowy.image.ImageValidator;
import se.lernia.snowy.image.StoredImage;
import se.lernia.snowy.security.CurrentUser;
import se.lernia.snowy.user.User;
import se.lernia.snowy.user.UserRepository;

import java.io.InputStream;
import java.time.Clock;
import java.time.temporal.ChronoUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.function.Supplier;

@Service
public class UserAvatarService {
    private static final Logger log = LoggerFactory.getLogger(UserAvatarService.class);
    private final UserProfileService profiles;
    private final ImageStorageService images;
    private final ImageValidator validator;
    private final UserRepository users;
    private final Clock clock;
    private final TransactionTemplate writes;

    public UserAvatarService(UserProfileService profiles, ImageStorageService images, ImageValidator validator,
                             UserRepository users, Clock clock, PlatformTransactionManager transactions) {
        this.profiles = profiles;
        this.images = images;
        this.validator = validator;
        this.users = users;
        this.clock = clock;
        this.writes = new TransactionTemplate(transactions);
    }

    public ImageContent openOwnAvatar() {
        return open(profiles::getCurrentAvatarKey);
    }

    public ImageContent openUserAvatar(Long id) {
        return open(() -> profiles.getAvatarKeyForAdmin(id));
    }

    // Each lookup reads current state, so a retry also checks access again.
    private ImageContent open(Supplier<String> keyLookup) {
        String key = requireAvatarKey(keyLookup);
        try {
            return images.open(key);
        } catch (ImageStorageException failure) {
            if (failure.reason() != ImageStorageException.Reason.MISSING) {
                throw failure;
            }
            // A concurrent replacement may have deleted the previous image after our lookup.
            String currentKey = requireAvatarKey(keyLookup);
            if (key.equals(currentKey)) {
                throw failure;
            }
            return images.open(currentKey);
        }
    }

    private String requireAvatarKey(Supplier<String> keyLookup) {
        String key = keyLookup.get();
        if (key == null) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        }
        return key;
    }

    public CurrentUserResponse replaceOwnAvatar(InputStream input, String mediaType) {
        if (TransactionSynchronizationManager.isActualTransactionActive()) {
            throw new IllegalStateException("Avatar replacement owns its transaction boundary");
        }
        CurrentUser initial = profiles.requireActiveIdentity();
        StoredImage staged;
        try (var validated = validator.validate(input, mediaType)) {
            staged = images.store(validated);
        }

        AtomicBoolean rolledBack = new AtomicBoolean();
        AtomicBoolean commitStarted = new AtomicBoolean();
        try {
            return writes.execute(status -> {
                TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                    @Override public void beforeCommit(boolean readOnly) { commitStarted.set(true); }
                    @Override public void afterCompletion(int outcome) {
                        rolledBack.set(outcome == STATUS_ROLLED_BACK);
                    }
                });
                User user = profiles.lockActiveUser(initial);
                String previous = user.getAvatarKey();
                user.updateAvatar(staged.key(), clock.instant().truncatedTo(ChronoUnit.MICROS));
                users.flush();
                deleteAfterCommit(previous);
                return CurrentUserResponse.from(user);
            });
        } catch (RuntimeException | Error failure) {
            // A rollback attempt after commit began cannot rule out a successful commit.
            if (rolledBack.get() && !commitStarted.get()) cleanup(staged.key());
            throw failure;
        }
    }

    public void deleteAfterCommit(String previous) {
        if (previous != null) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override public void afterCommit() { cleanup(previous); }
            });
        }
    }

    private void cleanup(String key) {
        try {
            images.delete(key);
        } catch (RuntimeException failure) {
            log.warn("Avatar cleanup failed");
        }
    }
}
