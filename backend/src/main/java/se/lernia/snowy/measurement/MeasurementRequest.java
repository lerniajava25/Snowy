package se.lernia.snowy.measurement;

import java.time.Instant;
import jakarta.persistence.*;

@Entity
@Table(name = "measurement_requests")
public class MeasurementRequest {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    @Column(name = "id", nullable = false)
    private Long id;

    @Column(name = "organization_id", nullable = false)
    private Long organizationId;

    @Column(name = "requested_by", nullable = false)
    private Long requestedBy;

    @Column(name = "assigned_to", nullable = true)
    private Long assignedTo;

    @Enumerated(EnumType.STRING)
    @Column(name = "assignment_type", nullable = false, length = 20)
    private AssignmentType assignmentType;

    @Column(name = "source_report_id", nullable = true)
    private Long sourceReportId;

    @Column(name = "result_report_id", nullable = true)
    private Long resultReportId;

    @Column(name = "latitude", nullable = false)
    private Double latitude;

    @Column(name = "longitude", nullable = false)
    private Double longitude;

    @Column(name = "message", nullable = false, length = 1000)
    private String message;

    @Enumerated(EnumType.STRING)
    @Column(name = "status", nullable = false, length = 20)
    private MeasurementRequestStatus status;

    @Column(name = "created_at", nullable = false)
    private Instant createdAt;

    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;

    @Column(name = "completed_at", nullable = true)
    private Instant completedAt;

    protected MeasurementRequest() {}
    public MeasurementRequest(Long organizationId, Long requestedBy, Long assignedTo,
            AssignmentType assignmentType, Long sourceReportId, Double latitude, Double longitude, String message) {
        this.organizationId = organizationId;
        this.requestedBy = requestedBy;
        this.assignedTo = assignedTo;
        this.assignmentType = assignmentType;
        this.sourceReportId = sourceReportId;
        this.latitude = latitude;
        this.longitude = longitude;
        this.message = message;
        status = MeasurementRequestStatus.PENDING;
    }

    @PrePersist
    private void initializeTimestamps() {
        createdAt = Instant.now();
        updatedAt = createdAt;
    }

    @PreUpdate
    private void updateTimestamp() { updatedAt = Instant.now(); }

    public Long getId() { return id; }
    public Long getOrganizationId() { return organizationId; }
    public Long getRequestedBy() { return requestedBy; }
    public Long getAssignedTo() { return assignedTo; }
    public AssignmentType getAssignmentType() { return assignmentType; }
    public Long getSourceReportId() { return sourceReportId; }
    public Long getResultReportId() { return resultReportId; }
    public Double getLatitude() { return latitude; }
    public Double getLongitude() { return longitude; }
    public String getMessage() { return message; }
    public MeasurementRequestStatus getStatus() { return status; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getUpdatedAt() { return updatedAt; }
    public Instant getCompletedAt() { return completedAt; }

    void accept(Long userId) {
        if (status != MeasurementRequestStatus.PENDING) throw new MeasurementRequestConflict(false);
        assignedTo = userId;
        status = MeasurementRequestStatus.IN_PROGRESS;
    }

    void complete(Long reportId) {
        if (status != MeasurementRequestStatus.IN_PROGRESS) throw new MeasurementRequestConflict(false);
        resultReportId = java.util.Objects.requireNonNull(reportId);
        completedAt = Instant.now();
        status = MeasurementRequestStatus.COMPLETED;
    }

    void cancel() {
        if (status != MeasurementRequestStatus.PENDING && status != MeasurementRequestStatus.IN_PROGRESS) {
            throw new MeasurementRequestConflict(false);
        }
        status = MeasurementRequestStatus.CANCELLED;
    }
}
