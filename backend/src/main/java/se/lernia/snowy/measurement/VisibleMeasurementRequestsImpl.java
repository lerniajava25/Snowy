package se.lernia.snowy.measurement;

import java.util.Optional;
import jakarta.persistence.EntityManager;
import org.springframework.data.domain.*;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.data.jpa.repository.support.SimpleJpaRepository;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;
import se.lernia.snowy.security.CurrentUser;
import se.lernia.snowy.security.Role;

class VisibleMeasurementRequestsImpl implements VisibleMeasurementRequests {
    private final SimpleJpaRepository<MeasurementRequest, Long> queries;

    VisibleMeasurementRequestsImpl(EntityManager entityManager) {
        queries = new SimpleJpaRepository<>(MeasurementRequest.class, entityManager);
    }

    private Specification<MeasurementRequest> visible(CurrentUser user) {
        return (root, query, cb) -> {
            var organization = cb.equal(root.get("organizationId"), user.organizationId());
            if (user.role() != Role.USER) return organization;
            return cb.and(organization, cb.or(cb.equal(root.get("assignedTo"), user.userId()),
                    cb.and(cb.equal(root.get("assignmentType"), AssignmentType.BROADCAST),
                            cb.equal(root.get("status"), MeasurementRequestStatus.PENDING),
                            cb.isNull(root.get("assignedTo")))));
        };
    }

    @Override
    public Optional<MeasurementRequest> findVisibleById(CurrentUser user, Long id) {
        return queries.findOne(visible(user).and((root, query, cb) -> cb.equal(root.get("id"), id)));
    }

    @Override
    public Page<MeasurementRequest> findVisible(CurrentUser user, MeasurementRequestStatus status,
            AssignmentType assignmentType, int page, int size, String sort) {
        // Match report pagination rules without widening the request sort allowlist.
        if (page < 0 || size < 1 || size > 100 || (long) page * size > Integer.MAX_VALUE
                || sort == null || !sort.matches("(createdAt|id),(asc|desc)")) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        String[] parts = sort.split(",");
        Sort order = Sort.by(Sort.Direction.fromString(parts[1]), parts[0]);
        if (!parts[0].equals("id")) order = order.and(Sort.by(Sort.Direction.fromString(parts[1]), "id"));
        Specification<MeasurementRequest> scope = visible(user);
        if (status != null) scope = scope.and((root, query, cb) -> cb.equal(root.get("status"), status));
        if (assignmentType != null) scope = scope.and((root, query, cb) -> cb.equal(root.get("assignmentType"), assignmentType));
        // Identical mandatory scope for content and count queries.
        return queries.findAll(scope, PageRequest.of(page, size, order));
    }
}
