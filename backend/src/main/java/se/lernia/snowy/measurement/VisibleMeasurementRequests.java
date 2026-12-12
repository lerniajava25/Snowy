package se.lernia.snowy.measurement;

import java.util.Optional;
import org.springframework.data.domain.Page;
import se.lernia.snowy.security.CurrentUser;

public interface VisibleMeasurementRequests {
    Optional<MeasurementRequest> findVisibleById(CurrentUser user, Long id);
    Page<MeasurementRequest> findVisible(CurrentUser user, MeasurementRequestStatus status,
            AssignmentType assignmentType, int page, int size, String sort);
}
