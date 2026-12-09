# Report authentication integration (Stage 4)

The shared `security.Role`, `CurrentUser` and `CurrentUserProvider` types are now defined.
Developer 4 supplies the production `CurrentUserProvider` bean and real authentication;
there is deliberately no production provider, JWT implementation or fallback identity.
Without a provider, report operations fail closed with sanitized 503 responses before
any repository or image-storage access. Test providers exist only in test sources.

`requireCurrentUser()` returns trusted user ID, organization ID and effective role.
Each call must validate authentication and recheck persisted membership, current role,
and both user/organization enabled flags. Never trust client IDs or stale JWT roles.
Missing, invalid, expired or inactive identities receive generic 401 UNAUTHENTICATED
with `WWW-Authenticate: Bearer`; functional permission denial uses 403. Developer 4
must also apply the shared ProblemDetail format to security/filter errors and protect
report routes before MVC parsing. ADMIN inherits AGENT and USER permissions.

Report reads invoke the provider inside a short read-only transaction. Creation invokes
it before image validation/storage and again inside the write transaction. The second
call must re-read current state, not return an unchecked request cache. Developer 4
must coordinate database locking with deactivation, role and membership changes so
authorization remains valid through transaction completion, including read-only
transactions. Identity/organization changes between upload and persistence are rejected.
No duplicate user/organization entities are introduced in the reporting domain.

Creation owns its transaction and refuses an existing transaction. Image validation
and upload run outside it; persistence, flush and response validation run inside it.
The response is returned only after commit. Future measurement completion must reuse
transactional persistence in its own atomic workflow rather than call this entry point.
Only an explicit ROLLED_BACK completion before the commit phase permits best-effort
deletion of the attempt's new image. Failures after commit starts conservatively retain
the image even if the manager subsequently attempts rollback: that cannot prove that
a lost connection did not mask a successful commit. UNKNOWN or absent completion
never permits deletion. Cleanup failure is
logged without identifiers and does not replace the original error. Automated orphan
reconciliation/retries are deferred; crashes, failed cleanup and uncertain outcomes
can leave retained objects requiring later conservative operational reconciliation.

Stage 4 supports POST and the three GET report endpoints, with page/size/sort only.
Unsupported query parameters (including deferred filters) are rejected, not silently
ignored. This is a staged subset of the approved API, not a change to its final contract.
No schema/dependency changes, report mutations or AI execution are included. Reports
remain PENDING. Developer 3 must integrate dispatch after commit, scoped image access,
conditional version/state writes and recovery in a later stage; no AI calls run now.
