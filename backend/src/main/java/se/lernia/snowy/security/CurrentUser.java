package se.lernia.snowy.security;

import se.lernia.snowy.user.Role;

public record CurrentUser(
        Long id,
        String email,
        String firstName,
        String lastName,
        Role role,
        Long organizationId,
        String organizationName
) {
}
