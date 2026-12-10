package se.lernia.snowy.user;

import org.junit.jupiter.api.Test;
import org.springframework.security.access.hierarchicalroles.RoleHierarchyImpl;
import org.springframework.security.core.authority.SimpleGrantedAuthority;

import java.util.List;
import java.util.Set;
import java.util.stream.Collectors;

import static org.junit.jupiter.api.Assertions.assertEquals;

class RoleHierarchyTests {

    @Test
    void adminInheritsAgentAndUserPermissions() {
        var hierarchy = RoleHierarchyImpl.fromHierarchy("ROLE_ADMIN > ROLE_AGENT\nROLE_AGENT > ROLE_USER");

        Set<String> authorities = hierarchy.getReachableGrantedAuthorities(
                        List.of(new SimpleGrantedAuthority("ROLE_ADMIN")))
                .stream()
                .map(org.springframework.security.core.GrantedAuthority::getAuthority)
                .collect(Collectors.toSet());

        assertEquals(Set.of("ROLE_ADMIN", "ROLE_AGENT", "ROLE_USER"), authorities);
    }

    @Test
    void agentInheritsUserPermissionsButNotAdminPermissions() {
        var hierarchy = RoleHierarchyImpl.fromHierarchy("ROLE_ADMIN > ROLE_AGENT\nROLE_AGENT > ROLE_USER");

        Set<String> authorities = hierarchy.getReachableGrantedAuthorities(
                        List.of(new SimpleGrantedAuthority("ROLE_AGENT")))
                .stream()
                .map(org.springframework.security.core.GrantedAuthority::getAuthority)
                .collect(Collectors.toSet());

        assertEquals(Set.of("ROLE_AGENT", "ROLE_USER"), authorities);
    }
}
