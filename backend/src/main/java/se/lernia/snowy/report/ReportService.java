package se.lernia.snowy.report;

import se.lernia.snowy.ai.dto.AnalysisResponse;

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
import se.lernia.snowy.user.Role;

@Service
public class ReportService {
    private static final Logger log = LoggerFactory.getLogger(ReportService.class);
    private final ReportRepository reports;
    private final ReportMapper mapper;
    private final ImageValidator validator;
    private final ImageStorageService images;
    private final ObjectProvider<CurrentUserProvider> identities;
    private final ObjectProvider<ReportAnalysisScheduler> schedulers;
    private final EntityManager entityManager;
    private final TransactionTemplate writes;
    private final TransactionTemplate reads;

    public ReportService(ReportRepository reports, ReportMapper mapper, ImageValidator validator,
            ImageStorageService images, ObjectProvider<CurrentUserProvider> identities,
            EntityManager entityManager, PlatformTransactionManager transactions,
            ObjectProvider<ReportAnalysisScheduler> schedulers) {
        this.reports = reports;
        this.mapper = mapper;
        this.validator = validator;
        this.images = images;
        this.identities = identities;
        this.schedulers = schedulers;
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
        return createForWorkflow(request, input, mediaType, (user, persist) -> persist.get());
    }

    /** Owns upload and transaction lifetime; workflow must invoke persist once in this transaction. */
    public <T> T createForWorkflow(CreateReportRequest request, InputStream input, String mediaType,
            java.util.function.BiFunction<CurrentUser, java.util.function.Supplier<ReportResponse>, T> workflow) {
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
                return workflow.apply(current, () -> {
                    Report report = reports.save(mapper.toNewReport(request, current.organizationId(),
                            current.userId(), staged.key()));
                    entityManager.flush();
                    scheduleAfterCommit(report);
                    // Validate generated IDs/version and map the PENDING snapshot before commit.
                    return mapper.toResponse(report);
                });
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

    public PageResponse<ReportResponse> list(int page, int size, String sort, ReportFilters filters) {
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
            var result = reports.findVisible(user, filters, paging);
            return PageResponse.of(result.getContent().stream().map(mapper::toResponse).toList(),
                    page, size, result.getTotalElements());
        });
    }

    public ReportResponse get(Long id) {
        return reads.execute(status -> mapper.toResponse(visible(id, currentUser())));
    }

    public AnalysisResponse analysis(Long id) {
        return reads.execute(status -> mapper.toAnalysisResponse(visible(id, currentUser())));
    }

    public AnalysisResponse retryAnalysis(Long id, RetryAnalysisRequest request) {
        return writes.execute(status -> {
            Report report = editable(id, currentUser(), false);
            checkVersion(report, request.version());
            if (report.getAiStatus() != AiStatus.FAILED) throw new InvalidAnalysisStateException();
            report.setAiSurfaceType(null);
            report.setAiAnalysis(null);
            report.setAiModel(null);
            report.setAiAnalyzedAt(null);
            report.setAiStatus(AiStatus.PENDING);
            mutated(report);
            scheduleAfterCommit(report);
            return mapper.toAnalysisResponse(report);
        });
    }

    private void scheduleAfterCommit(Report report) {
        // Capture the committed candidate, never a mutable managed entity in the callback.
        Long id = report.getId();
        Long organization = report.getOrganizationId();
        long version = report.getVersion();
        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
            @Override public void afterCommit() {
                try {
                    ReportAnalysisScheduler scheduler = schedulers.getIfAvailable();
                    // No production implementation until D3 execution and recovery are available.
                    if (scheduler != null) scheduler.schedule(id, organization, version);
                } catch (RuntimeException failure) {
                    log.warn("Report analysis dispatch failed after commit; recovery required");
                }
            }
        });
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

    public ReportResponse update(Long id, UpdateReportRequest request) {
        return writes.execute(status -> {
            Report report = editable(id, currentUser(), false);
            checkVersion(report, request.getVersion());
            mapper.applyMetadata(request, report);
            return mutated(report);
        });
    }

    public void delete(Long id, long version) {
        writes.executeWithoutResult(status -> {
            CurrentUser user = currentUser();
            if (user.role() != Role.ADMIN) throw new ResponseStatusException(HttpStatus.FORBIDDEN);
            Report report = visible(id, user);
            checkVersion(report, version);
            report.setDeletedAt(java.time.Instant.now());
            mutated(report);
        });
    }

    public ReportResponse confirm(Long id, ConfirmSurfaceRequest request) {
        return writes.execute(status -> {
            Report report = editable(id, currentUser(), true);
            checkVersion(report, request.version());
            if (report.getSurfaceType() != null && report.getSurfaceType() != request.surfaceType()) {
                report.markEdited();
            }
            report.setSurfaceType(request.surfaceType());
            report.setConfirmedAt(java.time.Instant.now());
            return mutated(report);
        });
    }

    public ReportResponse replaceImage(Long id, long version, InputStream input, String mediaType) {
        if (TransactionSynchronizationManager.isActualTransactionActive()) {
            throw new IllegalStateException("Image replacement owns its transaction boundary");
        }
        CurrentUser initial = reads.execute(status -> {
            CurrentUser user = currentUser();
            checkVersion(editable(id, user, false), version);
            return user;
        });
        StoredImage staged;
        try (ValidatedImage validated = validator.validate(input, mediaType)) {
            staged = images.store(validated);
        }
        AtomicBoolean rolledBack = new AtomicBoolean();
        AtomicBoolean commitStarted = new AtomicBoolean();
        try {
            return writes.execute(status -> {
                TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                    @Override public void beforeCommit(boolean readOnly) { commitStarted.set(true); }
                    @Override public void afterCompletion(int outcome) {
                        rolledBack.set(outcome == STATUS_ROLLED_BACK);
                    }
                });
                CurrentUser current = currentUser();
                if (!initial.userId().equals(current.userId())
                        || !initial.organizationId().equals(current.organizationId())) {
                    throw new ResponseStatusException(HttpStatus.FORBIDDEN);
                }
                Report report = editable(id, current, false);
                checkVersion(report, version);
                String previous = report.getImageKey();
                report.setImageKey(staged.key());
                report.markEdited();
                report.setAiSurfaceType(null);
                report.setAiAnalysis(null);
                report.setAiModel(null);
                report.setAiAnalyzedAt(null);
                report.setSurfaceType(null);
                report.setConfirmedAt(null);
                report.setAiStatus(AiStatus.PENDING);
                TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                    @Override public void afterCommit() { cleanupImage(previous); }
                });
                ReportResponse response = mutated(report);
                scheduleAfterCommit(report);
                return response;
            });
        } catch (RuntimeException | Error failure) {
            if (rolledBack.get() && !commitStarted.get()) cleanupImage(staged.key());
            throw failure;
        }
    }

    private void cleanupImage(String key) {
        try { images.delete(key); }
        catch (RuntimeException failure) { log.warn("Report image cleanup failed"); }
    }

    private Report editable(Long id, CurrentUser user, boolean authorOnly) {
        Report report = visible(id, user);
        if (!report.getUserId().equals(user.userId()) && (authorOnly || user.role() != Role.ADMIN)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        }
        return report;
    }

    private void checkVersion(Report report, long expected) {
        if (report.getVersion() != expected) throw new jakarta.persistence.OptimisticLockException();
    }

    private ReportResponse mutated(Report report) {
        // Explicitly dirty even an identical correction so every accepted mutation advances version.
        report.touch();
        entityManager.flush();
        return mapper.toResponse(report);
    }
}
