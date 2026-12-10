package se.lernia.snowy.report;

import java.util.ArrayList;
import jakarta.persistence.EntityManager;
import jakarta.persistence.criteria.Predicate;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.data.jpa.repository.support.SimpleJpaRepository;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;
import se.lernia.snowy.security.CurrentUser;
import se.lernia.snowy.security.Role;

class FilteredReportsImpl implements FilteredReports {
    private final SimpleJpaRepository<Report, Long> queries;

    FilteredReportsImpl(EntityManager entityManager) {
        queries = new SimpleJpaRepository<>(Report.class, entityManager);
    }

    @Override
    public Page<Report> findVisible(CurrentUser user, ReportFilters filters, Pageable pageable) {
        if (user.role() == Role.USER && filters.userId() != null && !user.userId().equals(filters.userId())) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        }
        Specification<Report> specification = (root, query, cb) -> {
            var predicates = new ArrayList<Predicate>();
            predicates.add(cb.equal(root.get("organizationId"), user.organizationId()));
            predicates.add(cb.isNull(root.get("deletedAt")));
            Long author = user.role() == Role.USER ? user.userId() : filters.userId();
            if (author != null) predicates.add(cb.equal(root.get("userId"), author));
            if (filters.surfaceType() != null) predicates.add(cb.equal(root.get("surfaceType"), filters.surfaceType()));
            if (filters.aiStatus() != null) predicates.add(cb.equal(root.get("aiStatus"), filters.aiStatus()));
            if (filters.minSnowDepthCm() != null) predicates.add(cb.greaterThanOrEqualTo(root.get("snowDepthCm"), filters.minSnowDepthCm()));
            if (filters.maxSnowDepthCm() != null) predicates.add(cb.lessThanOrEqualTo(root.get("snowDepthCm"), filters.maxSnowDepthCm()));
            if (filters.createdFrom() != null) predicates.add(cb.greaterThanOrEqualTo(root.get("createdAt"), filters.createdFrom()));
            if (filters.createdTo() != null) predicates.add(cb.lessThanOrEqualTo(root.get("createdAt"), filters.createdTo()));
            if (filters.bbox() != null) {
                var box = filters.bbox();
                predicates.add(cb.between(root.get("longitude"), box.west().doubleValue(), box.east().doubleValue()));
                predicates.add(cb.between(root.get("latitude"), box.south().doubleValue(), box.north().doubleValue()));
            }
            return cb.and(predicates.toArray(Predicate[]::new));
        };
        // The same mandatory scope and filters are used for content and count queries.
        return queries.findAll(specification, pageable);
    }
}
