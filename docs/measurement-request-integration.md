# Measurement request integration (Stage 7B)

Stage 7B implements creation, listing, detail, acceptance and cancellation under
`/api/v1/measurement-requests`, using the Stage 7A model and shared API contract.
Completion and notification writes are deliberately deferred to Stage 7C. This is
a staged implementation, not a change to the final mandatory notification contract;
broadcast creation is not production integration-ready until Stage 7C is complete.

## Developer 4 identity and assignee boundary

Developer 4 supplies `CurrentUserProvider` and `measurement.AssigneeEligibility` beans.
No production fallback identity or eligibility implementation is supplied. Missing
identity integration returns 503; individual creation also returns 503 if eligibility
integration is unavailable. Test doubles are confined to tests.

The provider follows [the existing authentication contract](report-authentication-contract.md),
including persisted role/membership/activity checks inside each transaction and
protection before MVC parsing. Inactive callers/organizations receive generic 401
with `WWW-Authenticate: Bearer`. All five routes require authentication.
Developer 4's literal `/measurement-requests/eligible-assignees` route must retain
its own mapping and authorization; it is not a request ID. Security/filter failures
must use the shared API ProblemDetail format, including before JSON parsing.

`boolean isEligible(Long organizationId, Long candidateId)` is the minimal internal
assignee contract. The organization comes exclusively from `CurrentUser`; the candidate
is an untrusted request reference. Return true only for an active account of any role
in that active organization. Missing, foreign and inactive candidates all return false,
mapped to generic 409 `RECIPIENT_NOT_ELIGIBLE`, without exposing their existence.
No user details or new user/organization entities are needed by Developer 2.

This call must join the existing write transaction, re-read persisted activity and
retain protection against deactivation until commit/rollback. Do not use a cached
directory lookup, HTTP request or REQUIRES_NEW transaction. Developer 4 must coordinate
the identity provider, eligibility check and administrative writes using a compatible
lock order: organization before user activity checks, and identity/eligibility locks
before measurement-request locks. Prefer compatible shared activity locks for readers;
administrative deactivation must acquire conflicting locks. Avoid upgrading a lock on
the same organization/user during assignment (including self-assignment), or acquiring
multiple user write locks in opposing order. Final concrete lock implementation belongs
to Developer 4 and must be tested with deactivation/role-change races before integration.

Acceptance uses the current active identity, not a client assignee. Request acceptance
and cancellation use an organization-scoped PESSIMISTIC_WRITE query inside the same
transaction as authorization, state change, flush and response mapping. No version
column or client version is added. Only one broadcast claimant can commit acceptance;
later claimants receive generic 409 `INVALID_STATE_TRANSITION`. Individual unauthorized
actions return 403 for visible requests, otherwise 404. Foreign IDs always return 404.
Creator cancellation survives a role downgrade without granting list/detail access.
Cancellation preserves assignment/source history; terminal transitions return 409.

## Stage 7C notification and completion requirements

Developer 2 must call Developer 4's internal notification service in the request
creation transaction. At creation, enumerate all active users of all roles in the
active organization, including the creator. Insert separate notification rows linked
to the request. Recheck activity and coordinate locks with concurrent deactivation;
any failure must roll back both request and all notifications. Do not send HTTP requests
to the manual notification endpoint, independently commit, or defer mandatory inserts
to afterCommit. Individual notification behavior and exact title/text remain a D2/D4
coordination decision. No notifications are inserted by Stage 7B.

The recipient population is a creation-time snapshot. Later activated/new users can
still see and claim an available broadcast. Reading a notification never accepts it.
Repeated creation POSTs have no exactly-once guarantee or durable deduplication key.

Completion must share the same request lock and create a fresh assignee-owned report
and completion fields atomically. It must handle completion/cancellation races, staged
image cleanup after confirmed rollback and AI dispatch only after commit. No completion
endpoint, notification service, migration or dependency is added in Stage 7B.
