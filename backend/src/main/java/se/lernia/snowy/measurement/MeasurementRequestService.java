package se.lernia.snowy.measurement;

import jakarta.persistence.EntityManager;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;
import se.lernia.snowy.api.PageResponse;
import se.lernia.snowy.measurement.dto.*;
import se.lernia.snowy.report.ReportRepository;
import se.lernia.snowy.report.ReportService;
import se.lernia.snowy.report.dto.CreateReportRequest;
import se.lernia.snowy.notification.NotificationService;
import se.lernia.snowy.security.*;
import se.lernia.snowy.user.Role;

@Service
public class MeasurementRequestService {
    private final MeasurementRequestRepository requests;
    private final MeasurementRequestMapper mapper;
    private final ReportRepository reports;
    private final ObjectProvider<CurrentUserProvider> identities;
    private final ObjectProvider<AssigneeEligibility> assignees;
    private final EntityManager entityManager;
    private final ReportService reportCreation;
    private final ObjectProvider<NotificationService> notifications;
    private final TransactionTemplate reads;
    private final TransactionTemplate writes;

    public MeasurementRequestService(MeasurementRequestRepository requests, MeasurementRequestMapper mapper,
            ReportRepository reports, ObjectProvider<CurrentUserProvider> identities,
            ObjectProvider<AssigneeEligibility> assignees, EntityManager entityManager,
            PlatformTransactionManager transactions, ReportService reportCreation,
            ObjectProvider<NotificationService> notifications) {
        this.reportCreation = reportCreation;
        this.notifications = notifications;
        this.requests = requests;
        this.mapper = mapper;
        this.reports = reports;
        this.identities = identities;
        this.assignees = assignees;
        this.entityManager = entityManager;
        reads = new TransactionTemplate(transactions);
        reads.setReadOnly(true);
        writes = new TransactionTemplate(transactions);
    }

    private CurrentUser currentUser() {
        var provider = identities.getIfAvailable();
        if (provider == null) throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE);
        return java.util.Objects.requireNonNull(provider.requireCurrentUser());
    }

    public MeasurementRequestResponse create(CreateMeasurementRequest body) {
        return writes.execute(transaction -> {
            CurrentUser user = currentUser();
            if (user.role() == Role.USER) throw new ResponseStatusException(HttpStatus.FORBIDDEN);
            if (body.assignmentType() == AssignmentType.INDIVIDUAL) {
                var eligibility = assignees.getIfAvailable();
                if (eligibility == null) throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE);
                if (!eligibility.isEligible(user.organizationId(), body.assignedTo())) {
                    throw new MeasurementRequestConflict(true);
                }
            }
            if (body.sourceReportId() != null) {
                reports.findByIdAndOrganizationIdAndDeletedAtIsNull(body.sourceReportId(), user.organizationId())
                        .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
            }
            NotificationService notifier = null;
            if (body.assignmentType() == AssignmentType.BROADCAST) {
                notifier = notifications.getIfAvailable();
                if (notifier == null) throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE);
            }
            MeasurementRequest request = requests.save(mapper.toNewRequest(body, user));
            if (notifier != null) notifier.createMeasurementNotifications(user, request.getId());
            return flushed(request);
        });
    }

    public CompleteMeasurementResponse complete(Long id, CreateReportRequest body,
            java.io.InputStream input, String mediaType) {
        return reportCreation.createForWorkflow(body, input, mediaType, (user, persist) -> {
            MeasurementRequest request = locked(id, user);
            if (!user.userId().equals(request.getAssignedTo())) deny(request, user);
            if (request.getStatus() != MeasurementRequestStatus.IN_PROGRESS) {
                throw new MeasurementRequestConflict(false);
            }
            var report = persist.get();
            request.complete(report.id());
            return new CompleteMeasurementResponse(flushed(request), report);
        });
    }

    public PageResponse<MeasurementRequestResponse> list(int page, int size, String sort,
            MeasurementRequestStatus status, AssignmentType assignmentType) {
        return reads.execute(transaction -> mapper.toPage(
                requests.findVisible(currentUser(), status, assignmentType, page, size, sort)));
    }

    public MeasurementRequestResponse get(Long id) {
        return reads.execute(transaction -> mapper.toResponse(requests.findVisibleById(currentUser(), id)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND))));
    }

    public MeasurementRequestResponse accept(Long id) {
        return writes.execute(transaction -> {
            CurrentUser user = currentUser();
            MeasurementRequest request = locked(id, user);
            if (request.getAssignmentType() == AssignmentType.INDIVIDUAL
                    && !user.userId().equals(request.getAssignedTo())) {
                deny(request, user);
            }
            // Same-organization broadcast losers receive only a generic state conflict,
            // even if the successful claim has removed their normal read access.
            request.accept(user.userId());
            return flushed(request);
        });
    }

    public MeasurementRequestResponse cancel(Long id) {
        return writes.execute(transaction -> {
            CurrentUser user = currentUser();
            MeasurementRequest request = locked(id, user);
            // Creator cancellation survives role changes without widening GET/list scope.
            if (!user.userId().equals(request.getRequestedBy()) && user.role() != Role.ADMIN) {
                deny(request, user);
            }
            request.cancel();
            return flushed(request);
        });
    }

    private MeasurementRequest locked(Long id, CurrentUser user) {
        return requests.lockByIdAndOrganizationId(id, user.organizationId())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
    }

    private void deny(MeasurementRequest request, CurrentUser user) {
        boolean visible = user.role() != Role.USER || user.userId().equals(request.getAssignedTo())
                || (request.getAssignmentType() == AssignmentType.BROADCAST
                    && request.getStatus() == MeasurementRequestStatus.PENDING && request.getAssignedTo() == null);
        throw new ResponseStatusException(visible ? HttpStatus.FORBIDDEN : HttpStatus.NOT_FOUND);
    }

    private MeasurementRequestResponse flushed(MeasurementRequest request) {
        entityManager.flush();
        return mapper.toResponse(request);
    }
}
