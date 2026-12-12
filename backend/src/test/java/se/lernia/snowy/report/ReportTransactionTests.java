package se.lernia.snowy.report;

import java.io.ByteArrayInputStream;
import java.math.BigDecimal;
import jakarta.persistence.EntityManager;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.http.HttpStatus;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.TransactionSystemException;
import org.springframework.transaction.support.AbstractPlatformTransactionManager;
import org.springframework.transaction.support.DefaultTransactionStatus;
import org.springframework.web.server.ResponseStatusException;
import se.lernia.snowy.image.*;
import se.lernia.snowy.report.dto.*;
import se.lernia.snowy.security.*;
import se.lernia.snowy.user.Role;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

class ReportTransactionTests {
    private final ReportRepository reports = mock(ReportRepository.class);
    private final ReportMapper mapper = mock(ReportMapper.class);
    private final ImageValidator validator = mock(ImageValidator.class);
    private final ImageStorageService images = mock(ImageStorageService.class);
    @SuppressWarnings("unchecked")
    private final ObjectProvider<CurrentUserProvider> providers = mock(ObjectProvider.class);
    private final CurrentUserProvider identity = mock(CurrentUserProvider.class);
    private final EntityManager entityManager = mock(EntityManager.class);
    private final TestTransactions transactions = new TestTransactions();
    @SuppressWarnings("unchecked")
    private final ObjectProvider<ReportAnalysisScheduler> schedulers = mock(ObjectProvider.class);
    private final ReportAnalysisScheduler scheduler = mock(ReportAnalysisScheduler.class);
    private ReportService service;
    private final CreateReportRequest request = new CreateReportRequest(59.0, 18.0, BigDecimal.ONE, null);

    @BeforeEach void setup() {
        service = new ReportService(reports, mapper, validator, images, providers, entityManager, transactions, schedulers);
        Report created = mock(Report.class);
        when(created.getVersion()).thenReturn(0L);
        when(reports.save(any())).thenReturn(created);
        when(schedulers.getIfAvailable()).thenReturn(scheduler);
        when(providers.getIfAvailable()).thenReturn(identity);
        when(identity.requireCurrentUser()).thenReturn(new CurrentUser(1L, 1L, Role.USER));
        when(validator.validate(any(), any())).thenReturn(mock(ValidatedImage.class));
        when(images.store(any())).thenReturn(new StoredImage("attempt-image", "image/png", 1));
    }

    private ReportResponse create() { return service.create(request, new ByteArrayInputStream(new byte[0]), "image/png"); }

    private ReportResponse replace() {
        return service.replaceImage(1L, 0, new ByteArrayInputStream(new byte[0]), "image/png");
    }

    private void existingReport() {
        Report report = mock(Report.class);
        when(report.getUserId()).thenReturn(1L);
        when(report.getVersion()).thenReturn(0L);
        when(report.getImageKey()).thenReturn("previous-image");
        when(reports.findByIdAndOrganizationIdAndDeletedAtIsNull(1L, 1L))
                .thenReturn(java.util.Optional.of(report));
    }

    @Test void replacementRollbackDeletesOnlyNewImage() {
        existingReport();
        doThrow(new jakarta.persistence.OptimisticLockException()).when(entityManager).flush();
        assertThatThrownBy(this::replace).isInstanceOf(jakarta.persistence.OptimisticLockException.class);
        verify(images).delete("attempt-image");
        verify(images, never()).delete("previous-image");
        verifyNoInteractions(scheduler);
    }

    @Test void replacementUncertainCommitRetainsBothImages() {
        existingReport();
        when(images.store(any())).thenAnswer(call -> {
            transactions.failCommit = true;
            return new StoredImage("attempt-image", "image/png", 1);
        });
        assertThatThrownBy(this::replace).isInstanceOf(TransactionSystemException.class);
        verify(images, never()).delete(anyString());
        verifyNoInteractions(scheduler);
    }

    @Test void replacementRuntimeCommitFailureRetainsBothImages() {
        existingReport();
        when(images.store(any())).thenAnswer(call -> {
            transactions.failCommitRuntime = true;
            return new StoredImage("attempt-image", "image/png", 1);
        });
        assertThatThrownBy(this::replace).isInstanceOf(IllegalStateException.class);
        verify(images, never()).delete(anyString());
        verifyNoInteractions(scheduler);
    }

    @Test void replacementCleanupFailureDoesNotFailCommittedMutation() {
        existingReport();
        doThrow(new IllegalStateException()).when(images).delete("previous-image");
        assertThatCode(this::replace).doesNotThrowAnyException();
        verify(images).delete("previous-image");
        verify(images, never()).delete("attempt-image");
    }

    @Test void replacementRechecksAuthorizationAfterUpload() {
        existingReport();
        when(identity.requireCurrentUser()).thenReturn(new CurrentUser(1L, 1L, Role.USER),
                new CurrentUser(2L, 1L, Role.ADMIN));
        assertThatThrownBy(this::replace).isInstanceOf(ResponseStatusException.class);
        verify(images).delete("attempt-image");
        verify(entityManager, never()).flush();
    }

    @Test void noProductionProviderFailsClosedForAllOperations() {
        when(providers.getIfAvailable()).thenReturn(null);
        for (Runnable action : new Runnable[] {this::create, () -> service.list(0, 20, "createdAt,desc",
                ReportFilters.parse(null, null, null, null, null, null, null, null)),
                () -> service.get(1L), () -> service.image(1L)}) {
            assertThatThrownBy(action::run).isInstanceOfSatisfying(ResponseStatusException.class,
                    error -> assertThat(error.getStatusCode()).isEqualTo(HttpStatus.SERVICE_UNAVAILABLE));
        }
        verifyNoInteractions(reports, images, validator);
    }

    @Test void uncertainCommitNeverDeletesStagedImage() {
        transactions.failCommit = true;
        assertThatThrownBy(this::create).isInstanceOf(TransactionSystemException.class);
        verify(images, never()).delete(anyString());
        verifyNoInteractions(scheduler);
    }

    @Test void confirmedRollbackDeletesOnlyAttemptImage() {
        doThrow(new IllegalStateException("synthetic database failure")).when(entityManager).flush();
        assertThatThrownBy(this::create).isInstanceOf(IllegalStateException.class);
        verify(images).delete("attempt-image");
        verify(images, times(1)).delete(anyString());
        verifyNoInteractions(scheduler);
    }

    @Test void absentSchedulerKeepsExecutionInactive() {
        when(schedulers.getIfAvailable()).thenReturn(null);
        assertThatCode(this::create).doesNotThrowAnyException();
        verifyNoInteractions(scheduler);
    }

    @Test void successfulCreationDispatchesOnlyAfterCommit() {
        doAnswer(call -> {
            assertThat(transactions.committed).isTrue();
            return null;
        }).when(scheduler).schedule(any(), any(), anyLong());
        create();
        verify(scheduler).schedule(any(), any(), eq(0L));
    }

    @Test void replacementDispatchFailureDoesNotFailCommittedChange() {
        existingReport();
        doAnswer(call -> {
            assertThat(transactions.committed).isTrue();
            throw new IllegalStateException("synthetic dispatch failure");
        }).when(scheduler).schedule(any(), any(), anyLong());
        assertThatCode(this::replace).doesNotThrowAnyException();
        verify(scheduler).schedule(any(), any(), eq(0L));
    }

    @Test void runtimeCommitFailureRetainsImageEvenWhenManagerReportsRollback() {
        transactions.failCommitRuntime = true;
        assertThatThrownBy(this::create).isInstanceOf(IllegalStateException.class);
        verify(images, never()).delete(anyString());
    }

    @Test void rollbackFailureNeverDeletesStagedImage() {
        transactions.failRollback = true;
        doThrow(new IllegalStateException("synthetic database failure")).when(entityManager).flush();
        assertThatThrownBy(this::create).isInstanceOf(TransactionSystemException.class);
        verify(images, never()).delete(anyString());
    }

    @Test void transactionStartFailureNeverDeletesStagedImage() {
        transactions.failBegin = true;
        assertThatThrownBy(this::create).isInstanceOf(TransactionSystemException.class);
        verify(images, never()).delete(anyString());
    }

    @Test void workflowFailureAfterPersistenceCleansImageEvenIfCleanupFails() {
        doThrow(new IllegalStateException("synthetic cleanup failure")).when(images).delete("attempt-image");
        var failure = new IllegalArgumentException("synthetic completion failure");
        assertThatThrownBy(() -> service.createForWorkflow(request, new ByteArrayInputStream(new byte[0]),
                "image/png", (user, persist) -> {
                    persist.get();
                    throw failure;
                })).isSameAs(failure);
        verify(reports).save(any());
        verify(images).delete("attempt-image");
        verifyNoInteractions(scheduler);
    }

    @Test void workflowUncertainCommitRetainsImageAndDoesNotDispatch() {
        transactions.failCommit = true;
        assertThatThrownBy(() -> service.createForWorkflow(request, new ByteArrayInputStream(new byte[0]),
                "image/png", (user, persist) -> persist.get())).isInstanceOf(TransactionSystemException.class);
        verify(reports).save(any());
        verify(images, never()).delete(anyString());
        verifyNoInteractions(scheduler);
    }

    private static class TestTransactions extends AbstractPlatformTransactionManager {
        boolean committed;
        boolean failCommit;
        boolean failCommitRuntime;
        boolean failRollback;
        boolean failBegin;
        @Override protected Object doGetTransaction() { return new Object(); }
        @Override protected void doBegin(Object transaction, TransactionDefinition definition) {
            if (failBegin) throw new TransactionSystemException("synthetic begin failure");
        }
        @Override protected void doCommit(DefaultTransactionStatus status) {
            if (failCommitRuntime) throw new IllegalStateException("synthetic uncertain commit");
            if (failCommit) throw new TransactionSystemException("synthetic uncertain commit");
            committed = true;
        }
        @Override protected void doRollback(DefaultTransactionStatus status) {
            if (failRollback) throw new TransactionSystemException("synthetic uncertain rollback");
        }
    }
}
