package se.lernia.snowy.measurement;

import jakarta.persistence.EntityManager;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.support.DefaultListableBeanFactory;
import org.springframework.http.HttpStatus;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.SimpleTransactionStatus;
import org.springframework.web.server.ResponseStatusException;
import se.lernia.snowy.measurement.dto.CreateMeasurementRequest;
import se.lernia.snowy.report.ReportRepository;
import se.lernia.snowy.security.*;
import se.lernia.snowy.user.Role;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

class MeasurementRequestIntegrationBoundaryTests {
    @Test void missingDeveloper4IntegrationsFailClosedBeforePersistence() {
        var beans = new DefaultListableBeanFactory();
        var requests = mock(MeasurementRequestRepository.class);
        var reports = mock(ReportRepository.class);
        var entityManager = mock(EntityManager.class);
        var transactions = mock(PlatformTransactionManager.class);
        when(transactions.getTransaction(any(TransactionDefinition.class))).thenReturn(new SimpleTransactionStatus());
        var service = new MeasurementRequestService(requests, new MeasurementRequestMapper(), reports,
                beans.getBeanProvider(CurrentUserProvider.class), beans.getBeanProvider(AssigneeEligibility.class),
                entityManager, transactions, mock(se.lernia.snowy.report.ReportService.class),
                beans.getBeanProvider(se.lernia.snowy.notification.NotificationService.class));
        var body = new CreateMeasurementRequest(AssignmentType.INDIVIDUAL, 2L, null, 59d, 18d, "Measure");
        unavailable(() -> service.create(body));
        unavailable(() -> service.list(0, 20, "createdAt,desc", null, null));
        unavailable(() -> service.get(1L));
        unavailable(() -> service.accept(1L));
        unavailable(() -> service.cancel(1L));
        beans.registerSingleton("currentUser", (CurrentUserProvider) () -> new CurrentUser(1L, 1L, Role.AGENT));
        unavailable(() -> service.create(body));
        unavailable(() -> service.create(new CreateMeasurementRequest(
                AssignmentType.BROADCAST, null, null, 59d, 18d, "Measure")));
        verifyNoInteractions(requests, reports, entityManager);
    }

    private void unavailable(org.assertj.core.api.ThrowableAssert.ThrowingCallable operation) {
        assertThatThrownBy(operation).isInstanceOfSatisfying(ResponseStatusException.class,
                error -> assertThat(error.getStatusCode()).isEqualTo(HttpStatus.SERVICE_UNAVAILABLE));
    }
}
