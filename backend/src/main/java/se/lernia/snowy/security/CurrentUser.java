package se.lernia.snowy.security;

import se.lernia.snowy.user.Role;
import com.fasterxml.jackson.annotation.JsonIgnore;

import java.util.UUID;

import static se.lernia.snowy.api.validation.ApiLimits.validId;

/** Trusted server identity, never bound from request data. */
public record CurrentUser(
        Long id,
        String email,
        String firstName,
        String lastName,
        Role role,
        Long organizationId,
        String organizationName,
        @JsonIgnore UUID sessionId
) {
    public CurrentUser {
        if (!validId(id) || !validId(organizationId) || role == null) {
            throw new IllegalArgumentException("Invalid current identity");
        }
    }

    public CurrentUser(Long id, String email, String firstName, String lastName, Role role,
                       Long organizationId, String organizationName) {
        this(id, email, firstName, lastName, role, organizationId, organizationName, null);
    }

    public CurrentUser(Long userId, Long organizationId, Role role) {
        this(userId, null, null, null, role, organizationId, null);
    }

    public Long userId() {
        return id;
    }
}
