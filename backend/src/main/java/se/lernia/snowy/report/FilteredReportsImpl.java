package se.lernia.snowy.report;

import java.math.BigDecimal;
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
import se.lernia.snowy.user.Role;

class FilteredReportsImpl implements FilteredReports {
    private final EntityManager entityManager;
    private final SimpleJpaRepository<Report, Long> queries;

    FilteredReportsImpl(EntityManager entityManager) {
        this.entityManager = entityManager;
        queries = new SimpleJpaRepository<>(Report.class, entityManager);
    }

    @Override
    public Page<Report> findVisible(CurrentUser user, ReportFilters filters, Pageable pageable) {
        return queries.findAll(visible(user, filters), pageable);
    }

    @Override
    public SnowDepthTotals sumVisibleSnowDepth(CurrentUser user, ReportFilters filters) {
        var builder = entityManager.getCriteriaBuilder();
        var query = builder.createTupleQuery();
        var report = query.from(Report.class);
        var sum = builder.coalesce(builder.sum(report.<BigDecimal>get("snowDepthCm")), BigDecimal.ZERO);
        query.select(builder.tuple(sum, builder.count(report)));
        query.where(visible(user, filters).toPredicate(report, query, builder));
        var result = entityManager.createQuery(query).getSingleResult();
        return new SnowDepthTotals(result.get(0, BigDecimal.class), result.get(1, Long.class));
    }

    private Specification<Report> visible(CurrentUser user, ReportFilters filters) {
        if (user.role() == Role.USER && filters.userId() != null && !user.userId().equals(filters.userId())) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        }
        return (root, query, cb) -> {
            var predicates = new ArrayList<Predicate>();
            predicates.add(cb.equal(root.get("organizationId"), user.organizationId()));
            predicates.add(cb.isNull(root.get("deletedAt")));
            Long author = user.role() == Role.USER ? user.userId() : filters.userId();
            if (author != null) predicates.add(cb.equal(root.get("userId"), author));
            if (filters.surfaceType() != null) predicates.add(cb.equal(root.get("surfaceType"), filters.surfaceType()));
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
    }
}
