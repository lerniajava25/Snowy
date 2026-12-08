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

    boolean existsByEmailIgnoreCase(String email);

    @EntityGraph(attributePaths = "organization")
    Page<User> findByOrganization_Id(Long organizationId, Pageable pageable);

    @EntityGraph(attributePaths = "organization")
    Page<User> findByOrganization_IdAndEnabled(Long organizationId, boolean enabled, Pageable pageable);
}
