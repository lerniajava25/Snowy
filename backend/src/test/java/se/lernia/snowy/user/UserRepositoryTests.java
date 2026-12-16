package se.lernia.snowy.user;

import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.data.jpa.test.autoconfigure.DataJpaTest;
import org.springframework.boot.jdbc.test.autoconfigure.AutoConfigureTestDatabase;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import se.lernia.snowy.organization.Organization;
import se.lernia.snowy.organization.OrganizationRepository;

import java.time.Instant;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

@Testcontainers
@DataJpaTest
@AutoConfigureTestDatabase(replace = AutoConfigureTestDatabase.Replace.NONE)
class UserRepositoryTests {
    @Container
    static final PostgreSQLContainer POSTGRES = new PostgreSQLContainer("postgres:17");

    @DynamicPropertySource
    static void database(DynamicPropertyRegistry registry) {
        registry.add("spring.datasource.url", POSTGRES::getJdbcUrl);
        registry.add("spring.datasource.username", POSTGRES::getUsername);
        registry.add("spring.datasource.password", POSTGRES::getPassword);
    }

    @Autowired private UserRepository users;
    @Autowired private OrganizationRepository organizations;

    @ParameterizedTest
    @ValueSource(booleans = {true, false})
    void lookupRequiresBothUserIdAndOrganization(boolean enabled) {
        Instant now = Instant.now();
        Organization own = organizations.save(new Organization("North", now));
        Organization other = organizations.save(new Organization("South", now));
        User target = users.saveAndFlush(User.create(own, "target@example.test", "hash", "Sam",
                "Test", Role.USER, enabled, now));

        User found = users.findByIdAndOrganization_Id(target.getId(), own.getId()).orElseThrow();
        assertEquals(target.getId(), found.getId());
        assertEquals(enabled, found.isEnabled());
        assertTrue(users.findByIdAndOrganization_Id(target.getId(), other.getId()).isEmpty());
        assertTrue(users.findByIdAndOrganization_Id(Long.MAX_VALUE, own.getId()).isEmpty());
    }
}
