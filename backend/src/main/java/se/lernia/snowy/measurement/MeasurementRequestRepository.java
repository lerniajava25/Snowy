package se.lernia.snowy.measurement;

import org.springframework.data.repository.Repository;

/** No unrestricted reads or deletion. Callers must authorize writes using trusted identity. */
public interface MeasurementRequestRepository extends Repository<MeasurementRequest, Long>, VisibleMeasurementRequests {
    MeasurementRequest save(MeasurementRequest request);
}
