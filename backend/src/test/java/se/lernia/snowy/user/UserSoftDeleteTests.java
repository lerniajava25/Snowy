package se.lernia.snowy.user;

import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;
import se.lernia.snowy.organization.Organization;

import java.time.Instant;

import static org.junit.jupiter.api.Assertions.*;

class UserSoftDeleteTests {
    private final Instant created = Instant.parse("2026-12-01T12:00:00Z");
    private final Instant deleted = created.plusSeconds(60);
    private final Organization organization = new Organization("Test", created);
    private final User user = User.create(organization, "sam@example.test", "old-hash",
            "Sam", "Test", Role.AGENT, true, created);

    private void persistUser() {
        ReflectionTestUtils.setField(user, "id", 42L);
    }

    @Test
    void clearsAccountDetailsAndKeepsHistoricalIdentity() {
        persistUser();
        user.updateAvatar("avatar.jpg", created.plusSeconds(10));
        user.softDelete(deleted, email -> false);

        assertEquals(42L, user.getId());
        assertSame(organization, user.getOrganization());
        assertEquals(Role.AGENT, user.getRole());
        assertEquals(created, user.getCreatedAt());
        assertEquals("Borttagen", user.getFirstName());
        assertEquals("användare", user.getLastName());
        assertEquals("deleted-42@deleted.invalid", user.getEmail());
        assertEquals("!", user.getPasswordHash());
        var encoder = new PasswordEncoderConfiguration().passwordEncoder();
        assertFalse(encoder.matches("!", user.getPasswordHash()));
        assertFalse(encoder.matches("old-password", user.getPasswordHash()));
        assertNull(user.getAvatarKey());
        assertNull(user.getAvatarUpdatedAt());
        assertFalse(user.isEnabled());
        assertEquals(deleted, user.getDeletedAt());
        assertEquals(deleted, user.getUpdatedAt());
    }

    @Test
    void deletionIsTerminalEvenForAnAlreadyInactiveUser() {
        persistUser();
        user.updateProfile(null, null, null, Role.AGENT, false, created);
        user.softDelete(deleted, email -> false);
        Instant later = deleted.plusSeconds(1);

        assertThrows(IllegalStateException.class, () ->
                user.updateProfile("new@example.test", "New", "Name", Role.ADMIN, true, later));
        assertThrows(IllegalStateException.class, () -> user.changePassword("new-hash", later));
        assertThrows(IllegalStateException.class, () -> user.updateAvatar("new.jpg", later));
        assertThrows(IllegalStateException.class, () -> user.softDelete(later, email -> false));
        assertFalse(user.isEnabled());
        assertEquals(deleted, user.getUpdatedAt());
        assertEquals(deleted, user.getDeletedAt());
        assertEquals("deleted-42@deleted.invalid", user.getEmail());
        assertNull(user.getAvatarKey());
    }

    @Test
    void ordinaryDeactivationRemainsReversible() {
        persistUser();
        user.updateProfile(null, null, null, Role.AGENT, false, created);
        assertNull(user.getDeletedAt());
        user.updateProfile(null, null, null, Role.AGENT, true, deleted);
        assertTrue(user.isEnabled());
        assertEquals("sam@example.test", user.getEmail());
    }

    @Test
    void releasesOriginalAddressEvenWhenItMatchesTheDefaultReplacement() {
        persistUser();
        user.updateProfile("DELETED-42@deleted.invalid", null, null, Role.AGENT, true, created);
        user.softDelete(deleted, email -> false);
        assertEquals("deleted-42-1@deleted.invalid", user.getEmail());
    }

    @Test
    void invalidDeletionLeavesAccountUnchanged() {
        assertThrows(IllegalStateException.class, () -> user.softDelete(deleted, email -> false));
        persistUser();
        assertThrows(IllegalArgumentException.class, () -> user.softDelete(null, email -> false));
        assertThrows(IllegalStateException.class, () -> user.softDelete(deleted, email -> {
            throw new IllegalStateException("Lookup failed");
        }));
        assertTrue(user.isEnabled());
        assertNull(user.getDeletedAt());
        assertEquals("sam@example.test", user.getEmail());
        assertEquals(created, user.getUpdatedAt());
    }
}
