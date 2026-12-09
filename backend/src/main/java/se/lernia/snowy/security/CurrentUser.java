package se.lernia.snowy.security;

import static se.lernia.snowy.api.validation.ApiLimits.validId;

/** Trusted server identity, never bound from request data. */
public record CurrentUser(Long userId, Long organizationId, Role role) {
    public CurrentUser {
        if (!validId(userId) || !validId(organizationId) || role == null) {
            throw new IllegalArgumentException("Invalid current identity");
        }
    }
}
