package se.lernia.snowy.user;

import jakarta.persistence.LockModeType;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.Optional;

public interface UserRepository extends JpaRepository<User, Long> {

    // Account operations exclude deleted users. Inherited findById remains available for history.
    @EntityGraph(attributePaths = "organization")
    @Query("select u from User u where lower(u.email) = lower(:email) and u.deletedAt is null")
    Optional<User> findByEmailIgnoreCase(@Param("email") String email);

    @EntityGraph(attributePaths = "organization")
    @Query("select u from User u where u.id = :id and u.deletedAt is null")
    Optional<User> findWithOrganizationById(@Param("id") Long id);

    @EntityGraph(attributePaths = "organization")
    @Query("select u from User u where u.id = :id and u.organization.id = :organizationId and u.deletedAt is null")
    Optional<User> findByIdAndOrganization_Id(@Param("id") Long id, @Param("organizationId") Long organizationId);

    // The global email index includes technical replacement addresses.
    boolean existsByEmailIgnoreCase(String email);

    boolean existsByEmailIgnoreCaseAndIdNot(String email, Long id);

    @EntityGraph(attributePaths = "organization")
    @Query("select u from User u where u.organization.id = :organizationId and u.deletedAt is null")
    Page<User> findByOrganization_Id(@Param("organizationId") Long organizationId, Pageable pageable);

    @EntityGraph(attributePaths = "organization")
    @Query("select u from User u where u.organization.id = :organizationId and u.enabled = :enabled "
            + "and u.deletedAt is null")
    Page<User> findByOrganization_IdAndEnabled(@Param("organizationId") Long organizationId,
            @Param("enabled") boolean enabled, Pageable pageable);

    @Query("select count(u) from User u where u.role = :role and u.deletedAt is null "
            + "and u.enabled = true and u.organization.enabled = true")
    long countActiveByRole(@Param("role") Role role);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select u from User u where u.id = :id and u.deletedAt is null")
    Optional<User> findByIdForUpdate(@Param("id") Long id);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select u from User u where u.id = :id and u.organization.id = :organizationId and u.deletedAt is null")
    Optional<User> findInOrganizationForUpdate(@Param("id") Long id, @Param("organizationId") Long organizationId);
}
