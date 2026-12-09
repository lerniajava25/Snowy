package se.lernia.snowy.user;

import jakarta.persistence.EntityManager;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

@Component
public class ActiveAdminGuard {
    private static final long LOCK_KEY = 741923805L;
    private final EntityManager entityManager;
    private final UserRepository users;

    public ActiveAdminGuard(EntityManager entityManager, UserRepository users) {
        this.entityManager = entityManager;
        this.users = users;
    }

    @Transactional
    public void lock() {
        entityManager.createNativeQuery("select pg_advisory_xact_lock(:lockKey)")
                .setParameter("lockKey", LOCK_KEY).getSingleResult();
    }

    public void requireAdminAfter(User target, Role newRole, boolean newEnabled) {
        if (target.getRole() == Role.ADMIN && target.isEnabled()
                && (newRole != Role.ADMIN || !newEnabled)
                && users.countActiveByRole(Role.ADMIN) <= 1) {
            throw new ActiveAdminRequiredException();
        }
    }
}
