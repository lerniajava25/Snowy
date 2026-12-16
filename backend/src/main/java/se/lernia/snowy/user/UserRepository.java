package se.lernia.snowy.user;

import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;

import java.util.Optional;

public interface UserRepository extends JpaRepository<User, Long> {

    @EntityGraph(attributePaths = "organization")
    Optional<User> findByEmailIgnoreCase(String email);

    @EntityGraph(attributePaths = "organization")
    Optional<User> findWithOrganizationById(Long id);

    @EntityGraph(attributePaths = "organization")
    Optional<User> findByIdAndOrganization_Id(Long id, Long organizationId);

    boolean existsByEmailIgnoreCase(String email);

    boolean existsByEmailIgnoreCaseAndIdNot(String email, Long id);

    @EntityGraph(attributePaths = "organization")
    Page<User> findByOrganization_Id(Long organizationId, Pageable pageable);

    @EntityGraph(attributePaths = "organization")
    Page<User> findByOrganization_IdAndEnabled(Long organizationId, boolean enabled, Pageable pageable);

    @org.springframework.data.jpa.repository.Query("select count(u) from User u where u.role = :role "
            + "and u.enabled = true and u.organization.enabled = true")
    long countActiveByRole(@org.springframework.data.repository.query.Param("role") Role role);

    @org.springframework.data.jpa.repository.Lock(jakarta.persistence.LockModeType.PESSIMISTIC_WRITE)
    @EntityGraph(attributePaths = "organization")
    @org.springframework.data.jpa.repository.Query("select u from User u where u.id = :id")
    Optional<User> findByIdForUpdate(@org.springframework.data.repository.query.Param("id") Long id);
}
