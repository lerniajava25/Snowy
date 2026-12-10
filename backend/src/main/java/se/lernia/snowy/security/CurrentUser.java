package se.lernia.snowy.security;

import se.lernia.snowy.user.Role;

import static se.lernia.snowy.api.validation.ApiLimits.validId;

/** Trusted server identity, never bound from request data. */
public record CurrentUser(
        Long id,
        String email,
        String firstName,
        String lastName,
        Role role,
        Long organizationId,
        String organizationName
) {
    public CurrentUser {
        if (!validId(id) || !validId(organizationId) || role == null) {
            throw new IllegalArgumentException("Invalid current identity");
        }
    }

    public Long userId() {
        return id;
    }
}