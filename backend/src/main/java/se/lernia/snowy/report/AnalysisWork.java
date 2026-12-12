package se.lernia.snowy.report;

/** Trusted internal work token. The image key is an immutable reference, not a lifetime lease. */
public record AnalysisWork(Long reportId, Long organizationId, long processingVersion, String imageKey) {
}
