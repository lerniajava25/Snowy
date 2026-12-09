package se.lernia.snowy.report;

import java.io.InputStream;
import java.util.concurrent.atomic.AtomicBoolean;
import jakarta.persistence.EntityManager;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;
import se.lernia.snowy.api.PageResponse;
import se.lernia.snowy.image.*;
import se.lernia.snowy.report.dto.*;
import se.lernia.snowy.security.*;

@Service
public class ReportService {
    private static final Logger log = LoggerFactory.getLogger(ReportService.class);
    private final ReportRepository reports;
    private final ReportMapper mapper;
    private final ImageValidator validator;
    private final ImageStorageService images;
    private final ObjectProvider<CurrentUserProvider> identities;
    private final EntityManager entityManager;
    private final TransactionTemplate writes;
    private final TransactionTemplate reads;

    public ReportService(ReportRepository reports, ReportMapper mapper, ImageValidator validator,
            ImageStorageService images, ObjectProvider<CurrentUserProvider> identities,
            EntityManager entityManager, PlatformTransactionManager transactions) {
        this.reports = reports;
        this.mapper = mapper;
        this.validator = validator;
        this.images = images;
        this.identities = identities;
        this.entityManager = entityManager;
        writes = new TransactionTemplate(transactions);
        reads = new TransactionTemplate(transactions);
        reads.setReadOnly(true);
    }

    private CurrentUser currentUser() {
        CurrentUserProvider provider = identities.getIfAvailable();
        // No production identity fallback: integration is unavailable until D4 supplies a provider.
        if (provider == null) throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE);
        return java.util.Objects.requireNonNull(provider.requireCurrentUser());
    }

    public ReportResponse create(CreateReportRequest request, InputStream input, String mediaType) {
        if (TransactionSynchronizationManager.isActualTransactionActive()) {
            throw new IllegalStateException("Report creation owns its transaction boundary");
        }
        CurrentUser initial = currentUser();
        StoredImage staged;
        try (ValidatedImage validated = validator.validate(input, mediaType)) {
            staged = images.store(validated);
        }
        AtomicBoolean rolledBack = new AtomicBoolean();
        AtomicBoolean commitStarted = new AtomicBoolean();
        try {
            return writes.execute(status -> {
                TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                    @Override public void beforeCommit(boolean readOnly) {
                        commitStarted.set(true);
                    }
                    @Override public void afterCompletion(int outcome) {
                        rolledBack.set(outcome == STATUS_ROLLED_BACK);
                    }
                });
                CurrentUser current = currentUser();
                if (!initial.userId().equals(current.userId())
                        || !initial.organizationId().equals(current.organizationId())) {
                    throw new ResponseStatusException(HttpStatus.FORBIDDEN);
                }
                Report report = reports.save(mapper.toNewReport(request, current.organizationId(),
                        current.userId(), staged.key()));
                entityManager.flush();
                // Validate generated IDs/version and map the PENDING snapshot before commit.
                return mapper.toResponse(report);
            });
        } catch (RuntimeException | Error failure) {
            // Some managers attempt rollback after a runtime commit failure. That does not
            // prove that the database did not commit before the connection was lost.
            if (rolledBack.get() && !commitStarted.get()) {
                try { images.delete(staged.key()); }
                catch (RuntimeException cleanupFailure) {
                    log.warn("Staged report image cleanup failed after confirmed rollback");
                }
            }
            // UNKNOWN (including commit connection loss) must never trigger deletion.
            throw failure;
        }
    }

    public PageResponse<ReportResponse> list(int page, int size, String sort) {
        if (page < 0 || size < 1 || size > 100 || (long) page * size > Integer.MAX_VALUE) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        if (!sort.matches("(createdAt|id|snowDepthCm),(asc|desc)")) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        String[] parts = sort.split(",");
        Sort order = Sort.by(Sort.Direction.fromString(parts[1]), parts[0]);
        if (!parts[0].equals("id")) order = order.and(Sort.by(Sort.Direction.fromString(parts[1]), "id"));
        PageRequest paging = PageRequest.of(page, size, order);
        return reads.execute(status -> {
            CurrentUser user = currentUser();
            var result = user.role() == Role.USER
                    ? reports.findAllByOrganizationIdAndUserIdAndDeletedAtIsNull(user.organizationId(), user.userId(), paging)
                    : reports.findAllByOrganizationIdAndDeletedAtIsNull(user.organizationId(), paging);
            return PageResponse.of(result.getContent().stream().map(mapper::toResponse).toList(),
                    page, size, result.getTotalElements());
        });
    }

    public ReportResponse get(Long id) {
        return reads.execute(status -> mapper.toResponse(visible(id, currentUser())));
    }

    public ImageContent image(Long id) {
        String key = reads.execute(status -> visible(id, currentUser()).getImageKey());
        return images.open(key);
    }

    private Report visible(Long id, CurrentUser user) {
        Report report = reports.findByIdAndOrganizationIdAndDeletedAtIsNull(id, user.organizationId())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
        if (user.role() == Role.USER && !report.getUserId().equals(user.userId())) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        }
        return report;
    }
}
