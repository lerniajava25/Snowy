package se.lernia.snowy.report;

/**
 * D3 must register an implementation only when asynchronous execution AND recovery are ready.
 * Called after commit; return promptly, do not execute provider calls on the request thread.
 * IDs come from an authorized committed report, never from client-supplied organization data.
 */
public interface ReportAnalysisScheduler {
    void schedule(Long reportId, Long organizationId, long pendingVersion);
}
