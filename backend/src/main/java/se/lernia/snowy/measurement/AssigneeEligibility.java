package se.lernia.snowy.measurement;

/**
 * Legacy direct-assignment boundary; pool creation no longer calls it.
 * When used, called inside the caller's write transaction with a trusted
 * organization and an untrusted candidate ID. Return true only for an active user
 * of any role in that active organization. Missing, foreign and disabled candidates
 * all return false. Recheck persisted activity and coordinate locks with identity
 * resolution and administrative deactivation until this transaction completes.
 * No independent transaction, cached eligibility or HTTP lookup is sufficient.
 * See docs/measurement-request-integration.md for locking and Stage 7C requirements.
 */
public interface AssigneeEligibility {
    boolean isEligible(Long organizationId, Long candidateId);
}
