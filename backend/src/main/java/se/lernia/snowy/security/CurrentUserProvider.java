package se.lernia.snowy.security;

/**
 * Developer 4 implements this boundary using verified authentication, never client IDs.
 * Each call rechecks the persisted user, organization membership, effective role and
 * both enabled flags. Invalid/inactive authentication yields generic 401 with
 * WWW-Authenticate: Bearer. Within a transaction, revalidate against current database
 * state and coordinate locks with deactivation/role updates until transaction completion.
 * A cached request identity or stale JWT role alone does not satisfy this contract.
 * See docs/report-authentication-contract.md for integration requirements.
 */
public interface CurrentUserProvider {
    CurrentUser requireCurrentUser();
}
