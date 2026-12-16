package se.lernia.snowy.user;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.Table;

import se.lernia.snowy.organization.Organization;

import java.time.Instant;
import java.util.function.Predicate;

@Entity
@Table(name = "users")
public class User {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "organization_id", nullable = false)
    private Organization organization;

    @Column(nullable = false)
    private String email;

    @Column(name = "password_hash", nullable = false)
    private String passwordHash;

    @Column(name = "first_name", nullable = false, length = 100)
    private String firstName;

    @Column(name = "last_name", nullable = false, length = 100)
    private String lastName;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 20)
    private Role role;

    @Column(nullable = false)
    private boolean enabled;

    @Column(name = "avatar_key", length = 500)
    private String avatarKey;

    @Column(name = "avatar_updated_at")
    private Instant avatarUpdatedAt;

    @Column(name = "deleted_at")
    private Instant deletedAt;

    @Column(name = "created_at", nullable = false)
    private Instant createdAt;

    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;

    protected User() {
    }

    User(
            Organization organization,
            String email,
            String passwordHash,
            String firstName,
            String lastName,
            Role role,
            boolean enabled,
            Instant now
    ) {
        this.organization = organization;
        this.email = email;
        this.passwordHash = passwordHash;
        this.firstName = firstName;
        this.lastName = lastName;
        this.role = role;
        this.enabled = enabled;
        this.createdAt = now;
        this.updatedAt = now;
    }

    public static User create(Organization organization, String email, String passwordHash,
            String firstName, String lastName, Role role, boolean enabled, Instant now) {
        return new User(organization, email, passwordHash, firstName, lastName, role, enabled, now);
    }

    public void updateProfile(String email, String firstName, String lastName, Role role, boolean enabled,
            Instant now) {
        requireNotDeleted();
        if (email != null) this.email = email;
        if (firstName != null) this.firstName = firstName;
        if (lastName != null) this.lastName = lastName;
        this.role = role;
        this.enabled = enabled;
        this.updatedAt = now;
    }

    public void changePassword(String passwordHash, Instant now) {
        requireNotDeleted();
        this.passwordHash = passwordHash;
        this.updatedAt = now;
    }

    public void updateAvatar(String avatarKey, Instant now) {
        requireNotDeleted();
        if (avatarKey == null || avatarKey.isBlank() || now == null) {
            throw new IllegalArgumentException("An avatar key and update time are required.");
        }
        this.avatarKey = avatarKey;
        this.avatarUpdatedAt = now;
        this.updatedAt = now;
    }

    public void softDelete(Instant now, Predicate<String> emailInUse) {
        requireNotDeleted();
        if (id == null) {
            throw new IllegalStateException("Only a persisted user can be deleted.");
        }
        if (now == null) {
            throw new IllegalArgumentException("A deletion time is required.");
        }

        // Check globally before mutating this entity. The unique index still guards concurrent writes.
        String replacement = "deleted-" + id + "@deleted.invalid";
        int suffix = 0;
        while (replacement.equalsIgnoreCase(email) || emailInUse.test(replacement)) {
            replacement = "deleted-" + id + "-" + (++suffix) + "@deleted.invalid";
        }

        firstName = "Borttagen";
        lastName = "användare";
        email = replacement;
        passwordHash = "!"; // Invalid BCrypt encoding, never a usable credential.
        avatarKey = null;
        avatarUpdatedAt = null;
        enabled = false;
        deletedAt = now;
        updatedAt = now;
    }

    private void requireNotDeleted() {
        if (deletedAt != null) {
            throw new IllegalStateException("A deleted user cannot be modified.");
        }
    }

    public Instant getDeletedAt() {
        return deletedAt;
    }

    public String getAvatarKey() {
        return avatarKey;
    }

    public Instant getAvatarUpdatedAt() {
        return avatarUpdatedAt;
    }

    public Long getId() {
        return id;
    }

    public Organization getOrganization() {
        return organization;
    }

    public String getEmail() {
        return email;
    }

    public String getPasswordHash() {
        return passwordHash;
    }

    public String getFirstName() {
        return firstName;
    }

    public String getLastName() {
        return lastName;
    }

    public Role getRole() {
        return role;
    }

    public boolean isEnabled() {
        return enabled;
    }

    public Instant getCreatedAt() {
        return createdAt;
    }

    public Instant getUpdatedAt() {
        return updatedAt;
    }
}
