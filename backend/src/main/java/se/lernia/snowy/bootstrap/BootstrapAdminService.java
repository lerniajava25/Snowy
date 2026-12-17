package se.lernia.snowy.bootstrap;

import jakarta.persistence.EntityManager;
import jakarta.validation.Validator;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.transaction.annotation.Transactional;
import se.lernia.snowy.organization.Organization;
import se.lernia.snowy.organization.OrganizationRepository;
import se.lernia.snowy.user.PasswordPolicy;
import se.lernia.snowy.user.Role;
import se.lernia.snowy.user.User;
import se.lernia.snowy.user.UserRepository;

import java.time.Clock;

public class BootstrapAdminService {
    private static final Logger log = LoggerFactory.getLogger(BootstrapAdminService.class);
    private static final long BOOTSTRAP_LOCK_KEY = 741923804L;
    private final EntityManager entityManager;
    private final OrganizationRepository organizations;
    private final UserRepository users;
    private final PasswordEncoder passwordEncoder;
    private final BootstrapAdminProperties properties;
    private final Clock clock;
    private final Validator validator;

    public BootstrapAdminService(EntityManager entityManager, OrganizationRepository organizations,
            UserRepository users, PasswordEncoder passwordEncoder, BootstrapAdminProperties properties,
            Clock clock, Validator validator) {
        this.entityManager = entityManager;
        this.organizations = organizations;
        this.users = users;
        this.passwordEncoder = passwordEncoder;
        this.properties = properties;
        this.clock = clock;
        this.validator = validator;
    }

    @Transactional
    public void bootstrap() {
        validateConfiguration();
        acquireBootstrapLock();
        if (organizations.count() != 0 || users.count() != 0) {
            throw new BootstrapAdminException("Bootstrap refused: organizations or users already exist.");
        }
        createOrganizationAndAdmin();
    }

    @Transactional
    public void bootstrapIfEmpty() {
        acquireBootstrapLock();
        boolean hasOrganizations = organizations.count() != 0;
        boolean hasUsers = users.count() != 0;
        if (hasOrganizations != hasUsers) {
            log.warn("Skipping automatic bootstrap: only one of the organizations and users tables contains data.");
        }
        if (hasOrganizations || hasUsers) {
            return;
        }
        validateConfiguration();
        createOrganizationAndAdmin();
    }

    private void acquireBootstrapLock() {
        entityManager.createNativeQuery("select pg_advisory_xact_lock(:lockKey)")
                .setParameter("lockKey", BOOTSTRAP_LOCK_KEY).getSingleResult();
    }

    private void createOrganizationAndAdmin() {
        var now = clock.instant();
        Organization organization = organizations.saveAndFlush(new Organization(properties.organizationName().trim(), now));
        String email = properties.email().trim();
        User admin = User.create(organization, email, passwordEncoder.encode(properties.password()),
                properties.firstName().trim(), properties.lastName().trim(), Role.ADMIN, true, now);
        users.saveAndFlush(admin);
    }

    private void validateConfiguration() {
        if (!validator.validate(properties).isEmpty()) {
            throw new BootstrapAdminException("Bootstrap configuration is invalid; check required fields and lengths.");
        }
        try {
            PasswordPolicy.validateNewPassword(properties.password());
        } catch (RuntimeException exception) {
            throw new BootstrapAdminException("APP_BOOTSTRAP_ADMIN_PASSWORD does not meet the password policy.");
        }
    }

}
