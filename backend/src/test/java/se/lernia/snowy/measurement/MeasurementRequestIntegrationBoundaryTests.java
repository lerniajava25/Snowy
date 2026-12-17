package se.lernia.snowy.measurement;

import jakarta.persistence.EntityManager;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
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

@ExtendWith(OutputCaptureExtension.class)
class MeasurementRequestIntegrationBoundaryTests {
    @Test void missingIdentityFailsClosedBeforePersistence() {
        var beans = new DefaultListableBeanFactory();
        var requests = mock(MeasurementRequestRepository.class);
        var reports = mock(ReportRepository.class);
        var entityManager = mock(EntityManager.class);
        var transactions = mock(PlatformTransactionManager.class);
        when(transactions.getTransaction(any(TransactionDefinition.class))).thenReturn(new SimpleTransactionStatus());
        var service = new MeasurementRequestService(requests, new MeasurementRequestMapper(), reports,
                beans.getBeanProvider(CurrentUserProvider.class),
                entityManager, transactions, mock(se.lernia.snowy.report.ReportService.class),
                beans.getBeanProvider(se.lernia.snowy.notification.NotificationService.class));
        var body = new CreateMeasurementRequest(AssignmentType.BROADCAST, null, null, 59d, 18d, "Measure");
        unavailable(() -> service.create(body));
        unavailable(() -> service.list(0, 20, "createdAt,desc", null, null));
        unavailable(() -> service.get(1L));
        unavailable(() -> service.accept(1L));
        unavailable(() -> service.cancel(1L));
        verifyNoInteractions(requests, reports, entityManager);
    }

    @Test void missingNotificationsAllowPoolCreationAndLogNoRequestData(CapturedOutput output) {
        var beans = new DefaultListableBeanFactory();
        beans.registerSingleton("currentUser", (CurrentUserProvider) () -> new CurrentUser(123L, 456L, Role.AGENT));
        var requests = mock(MeasurementRequestRepository.class);
        var reports = mock(ReportRepository.class);
        var entityManager = mock(EntityManager.class);
        var transactions = mock(PlatformTransactionManager.class);
        var transaction = new SimpleTransactionStatus();
        when(transactions.getTransaction(any(TransactionDefinition.class))).thenReturn(transaction);
        var mapper = spy(new MeasurementRequestMapper());
        var response = mock(se.lernia.snowy.measurement.dto.MeasurementRequestResponse.class);
        doReturn(response).when(mapper).toResponse(any());
        when(requests.save(any())).thenAnswer(call -> call.getArgument(0));
        var service = new MeasurementRequestService(requests, mapper, reports,
                beans.getBeanProvider(CurrentUserProvider.class), entityManager, transactions,
                mock(se.lernia.snowy.report.ReportService.class),
                beans.getBeanProvider(se.lernia.snowy.notification.NotificationService.class));
        assertThat(service.create(new CreateMeasurementRequest(
                AssignmentType.BROADCAST, null, null, 59d, 18d, "Private location details"))).isSameAs(response);
        var saved = org.mockito.ArgumentCaptor.forClass(MeasurementRequest.class);
        verify(requests).save(saved.capture());
        assertThat(saved.getValue().getAssignmentType()).isEqualTo(AssignmentType.BROADCAST);
        assertThat(saved.getValue().getStatus()).isEqualTo(MeasurementRequestStatus.PENDING);
        assertThat(saved.getValue().getAssignedTo()).isNull();
        assertThat(saved.getValue().getOrganizationId()).isEqualTo(456L);
        verify(entityManager).flush();
        verify(transactions).commit(transaction);
        assertThat(output.getOut()).contains("Measurement notifications unavailable; creating request without notifications")
                .doesNotContain("Private location details");

        clearInvocations(requests, entityManager);
        for (var body : new CreateMeasurementRequest[]{
                new CreateMeasurementRequest(AssignmentType.INDIVIDUAL, 789L, null, 59d, 18d, "Measure"),
                new CreateMeasurementRequest(AssignmentType.BROADCAST, 789L, null, 59d, 18d, "Measure")}) {
            assertThatThrownBy(() -> service.create(body)).isInstanceOfSatisfying(ResponseStatusException.class,
                    error -> assertThat(error.getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST));
        }
        verifyNoInteractions(requests, reports, entityManager);
    }

    private void unavailable(org.assertj.core.api.ThrowableAssert.ThrowingCallable operation) {
        assertThatThrownBy(operation).isInstanceOfSatisfying(ResponseStatusException.class,
                error -> assertThat(error.getStatusCode()).isEqualTo(HttpStatus.SERVICE_UNAVAILABLE));
    }
}
