package se.lernia.snowy.user;

import org.junit.jupiter.api.Test;
import se.lernia.snowy.organization.Organization;

import java.time.Instant;

import static org.junit.jupiter.api.Assertions.*;

class UserAvatarTests {
    private final Instant created = Instant.parse("2026-12-01T12:00:00Z");
    private final User user = User.create(new Organization("Test", created), "user@example.test",
            "hash", "Test", "User", Role.USER, true, created);

    @Test
    void newUserHasNoAvatar() {
        assertNull(user.getAvatarKey());
        assertNull(user.getAvatarUpdatedAt());
        assertEquals(created, user.getUpdatedAt());
    }

    @Test
    void addingAndReplacingAvatarUpdatesBothTimestamps() {
        Instant first = created.plusSeconds(10);
        user.updateAvatar("first.jpg", first);
        assertEquals("first.jpg", user.getAvatarKey());
        assertEquals(first, user.getAvatarUpdatedAt());
        assertEquals(first, user.getUpdatedAt());

        Instant second = first.plusSeconds(10);
        user.updateAvatar("second.jpg", second);
        assertEquals("second.jpg", user.getAvatarKey());
        assertEquals(second, user.getAvatarUpdatedAt());
        assertEquals(second, user.getUpdatedAt());
        assertEquals(created, user.getCreatedAt());
    }

    @Test
    void invalidUpdateLeavesExistingAvatarUnchanged() {
        Instant first = created.plusSeconds(10);
        user.updateAvatar("first.jpg", first);
        assertThrows(IllegalArgumentException.class, () -> user.updateAvatar(null, created));
        assertThrows(IllegalArgumentException.class, () -> user.updateAvatar("", created));
        assertThrows(IllegalArgumentException.class, () -> user.updateAvatar(" \t", created));
        assertThrows(IllegalArgumentException.class, () -> user.updateAvatar("second.jpg", null));
        assertEquals("first.jpg", user.getAvatarKey());
        assertEquals(first, user.getAvatarUpdatedAt());
        assertEquals(first, user.getUpdatedAt());
    }
}
