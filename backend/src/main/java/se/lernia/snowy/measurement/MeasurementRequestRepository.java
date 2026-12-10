package se.lernia.snowy.measurement;

import org.springframework.data.repository.Repository;

/** No unrestricted reads or deletion. Callers must authorize writes using trusted identity. */
public interface MeasurementRequestRepository extends Repository<MeasurementRequest, Long>, VisibleMeasurementRequests {
    MeasurementRequest save(MeasurementRequest request);

    @org.springframework.data.jpa.repository.Lock(jakarta.persistence.LockModeType.PESSIMISTIC_WRITE)
    @org.springframework.data.jpa.repository.Query("select r from MeasurementRequest r where r.id = :id and r.organizationId = :organizationId")
    java.util.Optional<MeasurementRequest> lockByIdAndOrganizationId(Long id, Long organizationId);
}
