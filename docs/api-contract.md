# Snowy shared MVP REST API contract

## Purpose, authority and readiness

This contract lets four developers implement and integrate the internal municipal winter-road reporting MVP independently. The catalogue distinguishes implemented profile and user deletion operations from the wider target API.

The governing inputs are [AGENTS.md](../AGENTS.md), [database-model.md](database-model.md), Flyway V1–V11 and the subsequently approved API decisions. The database model's previously open request visibility/cancellation, author-only confirmation and decimal policy questions are resolved by the approved API decisions documented here. Applied migrations are unchanged. The reported 252 successful integrity checks are prior project evidence, not API/runtime tests performed for this contract.

OpenAPI describes transport schemas; this document adds authorization, transactions and lifecycle rules. They must be changed together. OpenAPI uses JSON-compatible YAML 1.2 syntax, allowing local parsing without installing a YAML package. An operation marked **provisional** is a review candidate, not an integration-ready promise. SMHI weather is provisional; authentication configuration and AI recovery remain implementation gates even where DTOs are fixed. No endpoint implies permission to change the database model.

## Developer Quick Start

Read [AGENTS.md](../AGENTS.md), [database-model.md](database-model.md) and Flyway V1–V11 first. Then read this contract's conventions, authorization, ownership and relevant lifecycle sections, alongside [openapi.yaml](openapi.yaml) for exact DTOs, parameters, examples and HTTP responses. The endpoint catalogue below is the shared reference; do not invent parallel transport definitions.

After implementation approval, independent work can start within these boundaries:

| Developer | Responsibility | Independent starting work |
| --- | --- | --- |
| 1 — Frontend | React UI, TypeScript API client/types, Leaflet/GPS/camera, report/AI/request interfaces | Build types and mocked screens from approved schemas; implement multipart forms, pagination and conflict/error handling against fixtures. |
| 2 — Reporting/backend | Reports, images, measurement requests, filtering, pagination/errors, optimistic locking and all report persistence | Implement owned entities/repositories, DTO mapping, scoped report/request logic and tests using agreed identity/AI test doubles; define storage abstraction before provider selection. |
| 3 — AI/weather | Gemini/Spring AI analysis, execution/recovery, agent Tool Calling and SMHI integration | Implement isolated analysis/agent adapters and tests against agreed D2 interfaces; investigate SMHI mapping and recovery without freezing provisional weather behavior. |
| 4 — Security/users | User/Organization/Role, JWT/CurrentUser, administration and internal recipient eligibility checks | Implement owned model/DTO/service boundaries, identity and authorization tests; coordinate JWT lifecycle settings and obtain required dependency approvals before integration. Password hashing and the current password policy are documented below. |

Agree and reuse these boundaries; do not duplicate entities, enums, repositories or DTO owners:

- D4 CurrentUserProvider/CurrentUser supplies trusted identity, organization and effective role to D2/D3; every protected operation rechecks active identities.
- D2 owns ReportService, SurfaceType/AiStatus, ImageStorageService and conditional ReportAnalysisPersistence/AnalysisWork. D3 owns ImageAnalysisService/ImageAnalysisResult and execution/recovery; schedule only after commit and write results through D2's version/state checks.
- D2 completes a measurement request and creates its fresh report in one transaction.
- D2 owns PageResponse<T>/shared errors; D1 and all backend owners coordinate numeric types, nullability, multipart parts, versions and ProblemDetail. D3 owns AnalysisResponse even though D2 owns its HTTP read/retry endpoints.

Approved transport includes the report/measurement lifecycles, author-only confirmation, JWT Bearer, role/organization isolation, explicit report versions and pagination rules. Follow operation readiness markers. SMHI weather remains provisional. Do not treat its candidate DTOs as integration-ready. AI recovery/additional inputs, storage coordination and final shared interface signatures still require the named owners' coordination. New passwords require at least 8 Unicode code points. All passwords are subject to the BCrypt limit of 72 UTF-8 bytes. This quick start does not authorize implementation or new dependencies as part of the documentation-only task.

## API conventions

- Local development base URL: http://localhost:8080/api/v1. Path versioning is the only API versioning mechanism. OpenAPI info.version is document metadata, not content negotiation.
- English endpoint names, technical documentation and camelCase JSON fields. Use application/json except multipart uploads, image bytes and application/problem+json failures.
- IDs are numeric integers 1..9007199254740991; report versions are numeric integers 0..9007199254740991. Java uses Long; TypeScript uses number with Number.isSafeInteger checks. Reject fractional, unsafe or out-of-range client values with 400. Never serialize an unsafe BIGINT or silently coerce it to a string/rounded number. Before commit, generated IDs and incremented versions must remain in range; unexpected exhaustion is an internal failure requiring operational intervention, not an extra migration. Pagination uses separate Spring Data integer bounds: page and totalPages are 0..2147483647; totalElements remains a JavaScript-safe integer. See the pagination section for the stricter page/size offset check.
- Timestamps use Java Instant and ISO 8601 UTC strings ending in Z. All creation/update/confirmation/completion/read timestamps are server-generated. createdAt is persistence time, not an observation timestamp. Corrections do not create an audit history.
- Snow depth is a JSON number in centimetres, Java BigDecimal, from 0 to 9999.99 inclusive. Reject more than two fractional decimal places rather than rounding. OpenAPI multipleOf cannot enforce lexical scale by itself; server parsing/validation must. The bound is NUMERIC(6,2) storage capacity, not a practical snow-depth threshold.
- Separate request/response DTOs, manual mapping, no mapping dependency. Never serialize JPA entities directly. Reject unknown request properties and duplicate multipart fields; reject bodies on bodyless operations. Server-owned IDs, roles used as authority, timestamps, AI fields and storage keys are never accepted as report input.
- PATCH: omitted fields stay unchanged. Only report description may explicitly be null in PATCH. Nonempty update objects are required: report PATCH needs version plus at least one editable field; user PATCH needs at least one permitted field. No client updates to organization membership, ownership, lifecycle state, AI output or confirmation timestamps.
- Every required response property is present, including nullable values as explicit null. No password/hash or internal image key appears in any response. Fetch images through the authorized report image or own avatar endpoint. Responses contain no storage URLs.
- Path IDs and DELETE version query values are base-10 integer text; JSON values remain numeric. Report image replacement version is a text multipart part parsed as the same integer. Missing/invalid versions return 400, stale valid versions return 409. No ETag/If-Match protocol.

## Authentication, identity and logout

POST /auth/login exchanges email and password for SessionResponse and a refresh cookie. Login, refresh and logout follow the [browser session contract](#browser-sessions) and require no bearer token. Use Authorization: Bearer <accessToken> on every protected request, including image fetches. The [login rate limit](#login-rate-limit) returns generic 401 INVALID_CREDENTIALS for the first two failures and 429 on the third failure and during the block. The same rules apply to disabled accounts and organizations. Never disclose whether an account exists.

The server validates signature, algorithm, issuer, audience and expiration and resolves the current user, organization and effective role on the server. Recheck both enabled flags on every protected request. A valid, unexpired JWT is insufficient if either identity is disabled. Role changes must take effect on subsequent requests rather than trusting stale JWT role claims. Missing/expired/invalid token or no longer active identity returns generic 401 UNAUTHENTICATED with WWW-Authenticate: Bearer. Use 403 for a known active caller lacking a functional permission.

Keep access tokens in memory only. Exclude credentials from logs, errors and URLs. Clear private data and revoke image URLs on session end.

An authenticated active user of any role can change only their own password through `PUT /users/me/password`. This revokes all other sessions atomically. Passwords are BCrypt-hashed without trimming or normalization. The 72 UTF-8-byte limit applies to all passwords. The minimum of 8 Unicode code points applies only to user creation, the new password during a password change and bootstrap of the first ADMIN. Bootstrap also rejects whitespace-only passwords. Existing shorter passwords remain valid for login and as the current password during a change. Public registration and password reset remain unavailable.

ADMIN inherits AGENT, which inherits USER. Organizations and their initial administrators are provisioned manually by the system owner. There is no global organization CRUD endpoint or SYSTEM_ADMIN role. CurrentUserResponse includes organization ID/name. Municipal ADMIN may manage users only in their own organization; role in an authorized administration payload is the requested new role, never evidence of the caller's authority.

At least one enabled ADMIN must remain in the system across all enabled organizations. When an operation would disable, downgrade or soft-delete the last such ADMIN, the backend rejects it with 409 `ACTIVE_ADMIN_REQUIRED`. This check is global, not limited to the caller's organization; inactive organizations do not count toward the active-ADMIN minimum.

## Role and visibility matrix

All rows require enabled user and organization unless explicitly public. All resource access remains within the current organization.

| Action | USER | AGENT | ADMIN |
| --- | --- | --- | --- |
| Read, upload or replace avatar | Own | Own | Own |
| Create report | Own | Own | Own |
| Read report/image/analysis | Own, not deleted | Any, not deleted | Any, not deleted |
| Correct report, replace image, retry FAILED analysis | Own | Own | Any |
| Confirm/correct human surface | Original author only | Original author only | Original author only |
| Soft-delete report | No | No | Yes |
| Administer users | No | No | Yes |
| Create measurement request | No | Yes | Yes |
| View measurement requests | Assigned to self; available pending broadcasts | All | All |
| Accept individual request | Assigned self only | Assigned self only | Assigned self only |
| Claim pending broadcast | First eligible claimant | First eligible claimant | First eligible claimant |
| Complete in-progress request | Assigned self only | Assigned self only | Assigned self only |
| Cancel pending/in-progress request | Creator if authorized identity | Creator | Creator or ADMIN |
| Ask AI agent | No | Yes | Yes |
| Weather | Provisional active-user access | Provisional active-user access | Provisional active-user access |

A creator whose role later changes retains the approved creator cancellation rule; this does not grant broader request-list access. Operation-specific authorization is checked independently. For a known visible resource, denied action returns 403. Resources outside the organization, deleted reports, and resources not visible to the caller return indistinguishable 404. First scope by organization; never return a foreign resource's version, state, author or existence. Broadcast accept race conflicts can return generic 409 within the organization without exposing the winner, even when subsequent GET is no longer visible.

Every lookup, list count, filter, image access, AI tool and background write must be scoped by server identity. Client sourceReportId is a requested reference, not authority. Validate referenced reports within the organization; recheck claimant activity transactionally. Composite foreign keys are additional integrity protection, not access control.

## Endpoint overview

Paths below are relative to /api/v1. Developer 1 owns all frontend consumers; the owner column identifies the backend operation owner. Shared execution dependencies do not transfer entity/repository ownership.

| Method | Path | Operation ID | Owner | Success | Request | Response | Readiness |
| --- | --- | --- | --- | --- | --- | --- | --- |
| POST | /auth/login | login | D4 | 200 | LoginRequest | SessionResponse | Approved sessionId change |
| POST | /auth/refresh | refreshSession | D4 | 200 | Cookie + X-Snowy-Session-Id, no body | SessionResponse | Approved change |
| POST | /auth/logout | logout | D4 | 204 | Cookie + X-Snowy-Session-Id, no body | Empty | Approved change |
| GET | /users/me | getCurrentUser | D4 | 200 | None | CurrentUserResponse | Implemented |
| GET | /users/me/avatar | getOwnAvatar | D4 | 200 | None | Image bytes | Implemented |
| PUT | /users/me/avatar | replaceOwnAvatar | D4 | 200 | AvatarUpload | CurrentUserResponse | Implemented |
| PUT | /users/me/password | changeOwnPassword | D4 | 204 | ChangeOwnPasswordRequest | No body | Approved transport |
| GET | /users | listUsers | D4 | 200 | None | UserPage | Approved transport |
| POST | /users | createUser | D4 | 201 | CreateUserRequest | UserResponse | Approved transport |
| GET | /users/{id} | getUser | D4 | 200 | None | UserResponse | Approved transport |
| PATCH | /users/{id} | updateUser | D4 | 200 | UpdateUserRequest | UserResponse | Approved transport |
| DELETE | /users/{id} | deleteUser | D4 | 204 | None | No body | Implemented |
| POST | /reports | createReport | D2 | 201 | ReportUpload | ReportResponse | Approved transport |
| GET | /reports | listReports | D2 | 200 | None | ReportPage | Approved transport |
| GET | /reports/{id} | getReport | D2 | 200 | None | ReportResponse | Approved transport |
| PATCH | /reports/{id} | updateReport | D2 | 200 | UpdateReportRequest | ReportResponse | Approved transport |
| DELETE | /reports/{id} | deleteReport | D2 | 204 | None | No body | Approved transport |
| GET | /reports/{id}/image | getReportImage | D2 | 200 | None | Image bytes | Approved transport |
| PUT | /reports/{id}/image | replaceReportImage | D2 | 200 | ImageReplacement | ReportResponse | Approved transport |
| PUT | /reports/{id}/surface-confirmation | confirmReportSurface | D2 | 200 | ConfirmSurfaceRequest | ReportResponse | Approved transport |
| GET | /reports/{id}/analysis | getReportAnalysis | D2 | 200 | None | AnalysisResponse | Approved transport |
| POST | /reports/{id}/analysis | retryReportAnalysis | D2 | 202 | RetryAnalysisRequest | AnalysisResponse | Approved transport |
| POST | /measurement-requests | createMeasurementRequest | D2 | 201 | CreateMeasurementRequest | MeasurementRequestResponse | Approved transport |
| GET | /measurement-requests | listMeasurementRequests | D2 | 200 | None | MeasurementRequestPage | Approved transport |
| GET | /measurement-requests/{id} | getMeasurementRequest | D2 | 200 | None | MeasurementRequestResponse | Approved transport |
| POST | /measurement-requests/{id}/accept | acceptMeasurementRequest | D2 | 200 | None | MeasurementRequestResponse | Approved transport |
| POST | /measurement-requests/{id}/complete | completeMeasurementRequest | D2 | 201 | ReportUpload | CompleteMeasurementResponse | Approved transport |
| POST | /measurement-requests/{id}/cancel | cancelMeasurementRequest | D2 | 200 | None | MeasurementRequestResponse | Approved transport |
| POST | /agent/queries | queryAgent | D3 | 200 | AgentQueryRequest | AgentQueryResponse | Approved transport |
| GET | /weather | getWeather | D3 | 200 | None | WeatherResponse | Provisional |

There are 18 unique paths and 28 method/path operations: D2 owns 16, D3 owns 2, D4 owns 10. D1 owns transport consumption, not backend endpoints. Literal paths such as /users/me, /users/me/avatar and /users/me/password must not be interpreted as numeric IDs.

## Operation details and query definitions

Error status sets below include common transport/security failures; applicable error codes are defined later. Success bodies use the named schemas in the complete DTO catalogue. Requests with no body must not accept arbitrary state/identity fields.

### Browser sessions

**Approved target for the next implementation.** Browser sessions already exist for USER, AGENT and ADMIN under /api/v1. The sessionId response field, required session header and stricter logout confirmation below are pending. Deploy backend and frontend together. Older clients lack the header and legacy markers require a fresh login. See [PostgreSQL session storage and lock order](database-model.md#authentication-sessions).

| POST | Behaviour | HTTP statuses |
| --- | --- | --- |
| /auth/login | Existing credentials and rate limits. On success create a separate session, return SessionResponse and set the cookie. | 200, 400, 401, 403, 415, 429, 500, 503 |
| /auth/refresh | No bearer required. Rotate the matching single-use cookie and return SessionResponse with the same sessionId. Never touch login counters. | 200, 400, 401, 403, 503 |
| /auth/logout | No bearer required. Verify the matching credential and confirm termination before expiring the cookie with the same scope and Max-Age=0. | 204, 400, 401, 403, 503 |

All three require a trusted exact Origin and `X-Snowy-CSRF: 1` even on login. Reject missing or untrusted origin or missing/invalid CSRF header before mutations with 403 ACCESS_DENIED. Allow credentialed CORS only for the configured frontend origin, permit both X-Snowy-CSRF and X-Snowy-Session-Id on the relevant routes and allow unauthenticated OPTIONS preflight, retain Retry-After exposure. Use credentials: include for these requests. Never attach a stale bearer. Use Cache-Control: no-store. Only authentication routes consume the cookie. Other operations still require bearer authentication.

Login and refresh return a required `sessionId` (UUID) equal to the JWT `sid`. This stable identifier never authenticates a caller or authorizes a session lookup or mutation by itself.

After Origin and CSRF checks, refresh and logout require exactly one `X-Snowy-Session-Id` header containing the expected UUID. A missing, repeated (even identical), comma-joined or malformed value returns 400 `VALIDATION_FAILED` before credential processing. Resolve the session from the cookie digest and verify the binding under the existing transaction locks before rotation or logout. A missing, unknown or invalid cookie or a session mismatch returns generic 401 `UNAUTHENTICATED`. Never rotate or revoke another session based on a mismatched current cookie. No denied request sets, replaces or clears the cookie.

Logout returns 204 only after a matching current or known spent credential proves the intended session and the server confirms committed revocation or verifies that the session already expired or was revoked. An absent session record alone cannot confirm logout. An explicit retry requires the same ownership check.

Set a persistent host-only SnowyRefresh cookie with HttpOnly, SameSite=Strict, Path=/api/v1/auth and Secure by default (SESSION_COOKIE_SECURE=false only for an explicit local HTTP loopback frontend). Max-Age is remaining whole seconds to the fixed deadline, never reset to five days on rotation. Never put refresh credentials in JSON, logs, URLs, JS storage or tab messages.

- PostgreSQL determines the immutable deadline exactly 120 hours after login. Issue signed JWTs with sid bound to the session UUID and sub to its user. Cap expiry at the earlier of database time plus 15 minutes and the session deadline. Require fresh login for legacy JWTs without sid. On every protected call check the live session, owner, expiry and current user, role and organization. No clock tolerance may extend the session.
- Deployment invariant for all protected routes and account writes across replicas: retire and drain every legacy backend before enabling session-aware traffic. Legacy validators can accept JWTs from revoked sessions, and legacy password changes leave other refresh sessions usable. Never mix these versions during rollout or rollback. Follow the [Coolify cutover and rollback procedure](../README.md#versionsbyte-och-rollback). Rollback requires a compatible session-aware release, confirmed revocation of outstanding sessions and a fresh signing key shared by all replicas. JWT key rotation alone does not invalidate refresh credentials.
- Allow parallel device sessions. Role changes apply on the next request. Deny disabled organizations and disabled or deleted accounts on access and refresh. Disable and soft delete revoke all sessions. Reactivation requires fresh login. Password change revokes all except the caller's session without extending it. Logout invalidates that session's outstanding JWTs immediately.
- On refresh, expired or revoked credentials return generic 401 UNAUTHENTICATED. Detection of a spent token on refresh still requires committed revocation of the session identified by that spent digest before 401, even if the supplied UUID differs. Never revoke by header alone. There is no grace period. Return ProblemDetail as application/problem+json. On unavailable storage or unconfirmed commit return 503 SERVICE_UNAVAILABLE with no credentials. Confirmed rollback preserves the old token. A lost commit acknowledgement or lost response may mean rotation succeeded. Never automatically resubmit an uncertain token. Suspend renewal across tabs and require fresh login for uncertain rotation. Never claim logout succeeded until confirmed. Allow explicit retry of idempotent logout, including revocation by a known spent digest.

#### Browser coordination and UI

- Serialize login, refresh and logout with one origin-wide exclusive Web Lock through response processing. Share one refresh promise per tab. Use BroadcastChannel for changes and logout, never as a mutex. Use the server-issued sessionId in the shared non-secret active marker. Check the expected identity after acquiring the lock and before applying results. Require the refresh response sessionId to match the requested ID before installing any token. Locks are origin-scoped, so the server must check the cookie binding even when other origins share the cookie. Discard obsolete results and prevent queued refresh after logout. Other tabs clear private state on account change and obtain their own access token under the lock using the latest cookie. A normal rotation preserves sessionId.
- Without Web Locks disable automatic renewal and session restoration. Require explicit login after reload or JWT expiry, subject to pending logout protection. Preserve the intended logout ID and explicit retry across access expiry and reload. See [IndexedDB lock recovery](#indexeddb-lock-recovery). Never weaken replay detection.
- Keep access tokens and user data in memory only. On reload or browser restart, restore via refresh and /users/me before redirects only with a valid active marker. Without one, require fresh login and never adopt a session from a cookie alone. Refresh before expiry when active and check on resume and before sending. At absolute expiry clear private state, stop polling and require login. A temporary outage must not masquerade as confirmed expiry.
- Use stable session identity for images, requests, caches and stale responses instead of JWT string equality. Allow at most one renewal on a protected 401 and one retry of a safe read within the same session. Never replay a write automatically, including multipart uploads, reports and requests. Preserve existing confirmation and retry flows. Keep mock/backend isolation, Felicia's layout, styling, Swedish messages and other teams' features intact. The mock simulates rotation in memory per client. Reload clears the mock cookie and sessions. Cross-tab coordination, cookie attributes and restart persistence require verification against the real backend.

#### IndexedDB lock recovery

The fallback uses a same-origin IndexedDB record for explicit login and logout. Its random owner identifies one operation, independently of the session UUID. Acquire with an atomic add. Keep the connection open through response processing, with no transaction spanning network I/O. Verify ownership in each short transaction. Release only the matching claim, retrying local release once after 100 ms for a transient failure. Report persistent cleanup errors separately from the authentication result.

| Phase | Meaning | Explicit recovery |
| --- | --- | --- |
| `ready` | Claimed before dispatch | Eligible if abandoned |
| `sending` | Dispatch may have occurred and completion is uncertain | Refuse |
| `finished` | Request settled locally and ownership was rechecked | Eligible if abandoned |

Show a Swedish warning on lock failure, including when a successful server operation was followed by a cleanup failure. Recovery requires user confirmation. Read the claim, close the inspecting connection and request an exclusive IndexedDB version upgrade. An active owner keeps its connection open. If blocked, reject immediately and abort any delayed upgrade. In the upgrade transaction delete only the same eligible owner and phase seen during inspection. Report success only after commit. Distinguish an already absent record, a blocked attempt and an unsafe state.

Recovery affects only the local lock. Preserve the session marker, refresh cookie and pending logout target. Never automatically repeat login, refresh or logout, and never treat local recovery as logout confirmation. The user must explicitly retry the intended action.

Legacy boolean records and claims without a verified owner and phase cannot be recovered. An abandoned `sending` record can indefinitely block authentication operations. Neither elapsed time nor a closed connection proves that a delayed HTTP response cannot still set a cookie. Keep these records locked and direct the user to the administrator.

### login: POST /auth/login

Owner: Developer 4. Login uses V9 login counters and the [session tables](database-model.md#authentication-sessions).

Authorization: Public credential exchange; inactive identities cannot authenticate.

See [browser sessions](#browser-sessions) for cookie, Origin and CSRF requirements. Invalid credentials and disabled identities receive the same generic failure.

Request: application/json LoginRequest. Success: 200, SessionResponse. Documented HTTP statuses: 200, 400, 401, 403, 415, 429, 500, 503.

#### Login rate limit

Count failed authentications separately for each pair of normalized email address and client IP address. Trim the email and compare case-insensitively as in the existing login lookup. Do not alter the password. Derive the client address on the server using the [trusted proxy rules](../README.md#begränsning-av-inloggningsförsök). Never accept an address from the request body.

| Event for the same pair | Response | Counter and timing |
| --- | --- | --- |
| First failed authentication | 401 `INVALID_CREDENTIALS` | Start a fixed 15-minute window at this failure. |
| Second failure within the window | 401 `INVALID_CREDENTIALS` | Keep the original window start. |
| Third failure within the window | 429 `RATE_LIMITED` | Block immediately for 15 minutes from the third failure. Send `Retry-After: 900`. |
| Valid login request during a block, even with correct credentials | 429 `RATE_LIMITED` | Skip credential verification. Keep the original block expiry. |
| Successful login before a block | 200 `SessionResponse` | Clear the counter for this pair. |
| Rate-limit check or persistence unavailable | 503 `SERVICE_UNAVAILABLE` | Do not issue a token or count an authentication failure. |

An active block takes precedence over the observation window. At or after block expiry, or at window expiry without a block, start fresh with three attempts available. For example, failures at 10:00, 10:08 and 10:14 block the pair until 10:29. A request at 10:15 still receives 429. At 10:29 a failed authentication starts a new window with 401.

Apply identical failure responses and timing rules to wrong credentials, unknown or deleted accounts, disabled users and disabled organizations. Preserve the existing dummy password check for missing accounts when verification is allowed. Never disclose account status or remaining attempts. Input validation failures and server errors do not count. A block never changes `users.enabled`, permanently locks an account or affects existing sessions.

Every login 429 must include `Retry-After` as the remaining duration rounded **up** to whole seconds (1–900). CORS exposes this header to the configured frontend origin. Return `application/problem+json` with code `RATE_LIMITED`. The frontend reuses its error banner without a countdown and shows **För många inloggningsförsök. Försök igen senare.** The mock API reproduces the same responses and timing for a simulated client IP. Its in-memory state resets on reload.

Backend instances sharing the same `LOGIN_RATE_LIMIT_SECRET` persist counters in [PostgreSQL](database-model.md#login-attempts). The limit applies only to this pair. A different IP address has a separate counter.

### getCurrentUser: GET /users/me

Owner: Developer 4. Implemented.

Authorization: USER, AGENT and ADMIN with an enabled account and organization.

The server reads the current profile from the database. CurrentUserResponse always includes avatarUpdatedAt. An explicit null means the user has no avatar. A UTC Instant records the last successful upload or replacement. Other profile updates do not change this timestamp.

Request: No body. Success: 200, CurrentUserResponse. Documented HTTP statuses: 200, 400, 401, 403, 429, 500, 503.

### getOwnAvatar: GET /users/me/avatar

Owner: Developer 4. Implemented.

Authorization: USER, AGENT and ADMIN can read only their own avatar. The server verifies the authenticated user's active account, active organization and current membership. The bearer token identifies the caller.

Request: No body or query parameters. Success: 200, raw image/jpeg, image/png or image/webp bytes. The response sets Content-Type, Content-Length in bytes and Cache-Control: private, no-store. Fetch the image only when avatarUpdatedAt has a value.

| HTTP status | Problem code | Condition |
| --- | --- | --- |
| 400 | VALIDATION_FAILED | Request body or parameters supplied |
| 401 | UNAUTHENTICATED | Missing or invalid authentication, inactive user or organization, or membership mismatch |
| 404 | RESOURCE_NOT_FOUND | The user has no avatar reference |
| 500 | INTERNAL_ERROR | A referenced object is missing or another storage or internal failure occurs before streaming |

### replaceOwnAvatar: PUT /users/me/avatar

Owner: Developer 4. Implemented.

Authorization: USER, AGENT and ADMIN can upload or replace only their own avatar. The same account, organization and membership checks apply before storage and again under lock.

Request: multipart/form-data AvatarUpload with exactly one file part named image. No query parameters, user ID, report JSON, version or additional parts. The shared validator checks the declared media type against the file structure and decoded JPEG, PNG or WebP content. Limits are 10000000 file bytes, 11000000 bytes for the entire multipart request, 10000 pixels per side and 25000000 pixels total.

Success: 200, full CurrentUserResponse for both first upload and replacement. The server sets avatarUpdatedAt to the new UTC Instant at microsecond precision. Use the returned profile to refresh the session and fetch the image separately.

| HTTP status | Problem code | Condition |
| --- | --- | --- |
| 400 | VALIDATION_FAILED | Missing file in an empty form (field image, code REQUIRED) |
| 400 | INVALID_REQUEST | Query parameters, duplicate or extra parts, wrong field name or a text part |
| 400 | INVALID_IMAGE | Empty, corrupt or undecodable image, mismatched declared type or invalid dimensions |
| 401 | UNAUTHENTICATED | Missing or invalid authentication, inactive user or organization, or membership mismatch |
| 403 | ACCESS_DENIED | Authenticated user or organization identity changes during upload |
| 413 | IMAGE_TOO_LARGE | File or request exceeds the byte limit |
| 415 | UNSUPPORTED_MEDIA_TYPE | Wrong request media type or unsupported image media type |
| 500 | INTERNAL_ERROR | Storage, database or other internal failure |
| 503 | SERVICE_UNAVAILABLE | Image validation capacity exhausted or storage reports temporary unavailability |

The service validates and stores the new image under a fresh key outside the write transaction. It locks the active organization for reading, then the user for writing. Concurrent replacements read the previous key under the user lock. The transaction updates the reference and both timestamps together. Only after commit does the service attempt to delete the previous object. Cleanup failure is logged without keys and leaves the successful response intact.

Only a confirmed rollback before the commit phase permits deletion of the newly staged object. If commit has started or completion is uncertain, the service retains potentially referenced objects. Neither endpoint exposes a storage key, file path or S3 address.

### changeOwnPassword: PUT /users/me/password

Owner: Developer 4. Implemented; available to every authenticated role.

Authorization: USER, AGENT or ADMIN with an active account and active organization. The server derives the target account from the authenticated identity; the request has no user ID and can change only that user's password.

The current password must match exactly. Neither password is trimmed or normalized. Both must be non-empty; the existing password policy rejects values longer than 72 UTF-8 bytes. An over-limit current password is treated as an invalid current password. The new password is BCrypt-hashed before storage. Verify the live calling session under lock. A successful change atomically revokes every other session and preserves the current session deadline.

Request: application/json ChangeOwnPasswordRequest. Success: 204 No Content, no response body. Documented HTTP statuses: 204, 400, 401, 403, 415, 429, 500, 503.

| Field | Required | Schema/rules |
| --- | --- | --- |
| currentPassword | Yes | Required `Password`. Non-empty values shorter than 8 Unicode code points are allowed. Compared exactly as supplied against the stored password hash, maximum 72 UTF-8 bytes. A mismatch or over-limit value returns 400 `CURRENT_PASSWORD_INVALID`. |
| newPassword | Yes | Required `NewPassword`. At least 8 Unicode code points and at most 72 UTF-8 bytes. No character composition requirements. Either length violation returns HTTP 400 VALIDATION_FAILED. |

### listUsers: GET /users

Owner: Developer 4. Approved transport; implementation gates still apply.

Authorization: ADMIN within own active organization.

List administrative users. Exclude deleted accounts from items and totals before pagination, even with `enabled=false`.

Request: No body. Success: 200, UserPage. Documented HTTP statuses: 200, 400, 401, 403, 429, 500, 503.

| Parameter | In | Required | Schema/rules |
| --- | --- | --- | --- |
| page | query | No | {"type":"integer","minimum":0,"maximum":2147483647,"default":0}. Zero-based page index 0..2147483647 (Spring Data PageRequest int). Calculate offset = (long) page * size with checked long arithmetic; the JPA offset must not exceed 2147483647. Reject unsupported page/size/offset ranges with 400 VALIDATION_FAILED before querying; do not truncate or wrap. |
| size | query | No | {"type":"integer","minimum":1,"maximum":100,"default":20}. Reject values outside 1..100. |
| sort | query | No | {"type":"string","enum":["createdAt,asc","createdAt,desc","id,asc","id,desc","email,asc","email,desc","lastName,asc","lastName,desc"],"default":"createdAt,desc"}. One field,direction pair. Append id in the same direction as a deterministic tie-breaker unless sorting by id. |
| enabled | query | No | {"type":"boolean"}. Optional active/inactive filter. |

### createUser: POST /users

Owner: Developer 4. Approved transport; implementation gates still apply.

Authorization: ADMIN within own active organization.

Server supplies organization. The server hashes the supplied `NewPassword` with BCrypt without trimming or normalization. At least 8 Unicode code points and at most 72 UTF-8 bytes. No character composition requirements. Either length violation returns HTTP 400 VALIDATION_FAILED. Global email conflict gives generic EMAIL_UNAVAILABLE, without account/organization details.

Request: application/json CreateUserRequest. Success: 201, UserResponse. Documented HTTP statuses: 201, 400, 401, 403, 409, 415, 429, 500, 503. Location: /api/v1/users/{id}.

### getUser: GET /users/{id}

Owner: Developer 4. Approved transport; implementation gates still apply.

Authorization: ADMIN within own active organization.

Retrieve an active or inactive administrative user. Missing, deleted and out-of-organization accounts return the same 404 `RESOURCE_NOT_FOUND`.

Request: No body. Success: 200, UserResponse. Documented HTTP statuses: 200, 400, 401, 403, 404, 429, 500, 503.

| Parameter | In | Required | Schema/rules |
| --- | --- | --- | --- |
| id | path | Yes | {"$ref":"#/components/schemas/Id"}. Resource ID; never an authorization credential. |

### updateUser: PATCH /users/{id}

Owner: Developer 4. Approved transport; implementation gates still apply.

Authorization: ADMIN within own active organization.

Setting `enabled=false` remains reversible deactivation. It retains account details, avatar and email reservation. Every PATCH on a deleted account returns 404 `RESOURCE_NOT_FOUND`, including attempts to reactivate it.

No organization/password changes. No version column; report optimistic locking does not apply. Role/enabled changes affect subsequent protected requests. The last enabled ADMIN in the system cannot be disabled or downgraded: the backend checks globally across all enabled organizations and returns 409 `ACTIVE_ADMIN_REQUIRED` if the update would leave none. Email conflicts remain global and return 409 `EMAIL_UNAVAILABLE` without account details.

Request: application/json UpdateUserRequest. Success: 200, UserResponse. Documented HTTP statuses: 200, 400, 401, 403, 404, 409, 415, 429, 500, 503.

| Parameter | In | Required | Schema/rules |
| --- | --- | --- | --- |
| id | path | Yes | {"$ref":"#/components/schemas/Id"}. Resource ID; never an authorization credential. |

### deleteUser: DELETE /users/{id}

Owner: Developer 4. Implemented with Flyway V8 (`V8__add_user_soft_delete.sql`).

Authorization: ADMIN within own active organization. Derive the organization from the authenticated administrator. Reject self-deletion with 403 `ACCESS_DENIED`. Return the same 404 `RESOURCE_NOT_FOUND` for a missing, already deleted or out-of-organization user.

Request: No body. Success: 204 No Content after commit. Documented HTTP statuses: 204, 400, 401, 403, 404, 409, 429, 500, 503.

| Parameter | In | Required | Schema/rules |
| --- | --- | --- | --- |
| id | path | Yes | {"$ref":"#/components/schemas/Id"}. Resource ID; never an authorization credential. |

1. Use the same transaction-scoped PostgreSQL advisory lock as PATCH through `ActiveAdminGuard`. Recheck the administrator and lock the organization-scoped target before changing it. Reject removal of the last enabled ADMIN across all enabled organizations with 409 `ACTIVE_ADMIN_REQUIRED`.
2. In that transaction, set `deleted_at` and `enabled=false`. Replace first name, last name, email and password hash with non-personal technical values. The replacement cannot grant access. Release the original email for reuse after commit. Clear both `avatar_key` and `avatar_updated_at`.
3. Only after confirmed commit, attempt to delete the previous avatar object using the avatar replacement cleanup policy. Log failures without storage keys and keep the successful 204. Never delete the previous object on rollback or uncertain commit.

Soft deletion revokes all sessions in the same transaction. Deleted users cannot log in, use existing JWTs on subsequent protected requests, be reactivated or appear in user administration. Reusing an email never transfers the deleted account's identity or history.

Preserve user ID, organization membership, reports, report images, measurement requests and historical links. Existing cancellation rules for disabled assignees apply. Clearing account fields does not guarantee full anonymization. Images, free text, locations and linked records may still identify the person.

### createReport: POST /reports

Owner: Developer 2. Approved transport; implementation gates still apply.

Authorization: All roles; enabled authenticated user and organization.

One report JSON part and one image. Server sets author, organization, null human/AI output and PENDING. Return committed PENDING snapshot without waiting for Gemini. Dispatch only after commit. No expected version on creation.

Request: multipart/form-data ReportUpload. Success: 201, ReportResponse. Documented HTTP statuses: 201, 400, 401, 403, 413, 415, 429, 500, 503. Location: /api/v1/reports/{id}.

### listReports: GET /reports

Owner: Developer 2. Approved transport; implementation gates still apply.

Authorization: USER: own non-deleted reports. AGENT/ADMIN: any non-deleted report in own organization.

List and filter reports

Request: No body. Success: 200, ReportPage. Documented HTTP statuses: 200, 400, 401, 403, 429, 500, 503.

| Parameter | In | Required | Schema/rules |
| --- | --- | --- | --- |
| page | query | No | {"type":"integer","minimum":0,"maximum":2147483647,"default":0}. Zero-based page index 0..2147483647 (Spring Data PageRequest int). Calculate offset = (long) page * size with checked long arithmetic; the JPA offset must not exceed 2147483647. Reject unsupported page/size/offset ranges with 400 VALIDATION_FAILED before querying; do not truncate or wrap. |
| size | query | No | {"type":"integer","minimum":1,"maximum":100,"default":20}. Reject values outside 1..100. |
| sort | query | No | {"type":"string","enum":["createdAt,asc","createdAt,desc","id,asc","id,desc","snowDepthCm,asc","snowDepthCm,desc"],"default":"createdAt,desc"}. One field,direction pair. Append id in the same direction as a deterministic tie-breaker unless sorting by id. |
| bbox | query | No | {"type":"string","example":"18.00,59.20,18.20,59.40"}. Exactly west,south,east,north; finite longitude [-180,180], latitude [-90,90]; west <= east and south <= north. Inclusive bounds. Date-line crossing rejected. |
| surfaceType | query | No | {"$ref":"#/components/schemas/SurfaceType"}. Human-confirmed classification only; UNKNOWN is not null. |
| aiStatus | query | No | {"$ref":"#/components/schemas/AiStatus"}. AI status. |
| minSnowDepthCm | query | No | {"$ref":"#/components/schemas/SnowDepth"}. Inclusive minimum. |
| maxSnowDepthCm | query | No | {"$ref":"#/components/schemas/SnowDepth"}. Inclusive maximum; minimum <= maximum. |
| createdFrom | query | No | {"$ref":"#/components/schemas/Instant"}. Inclusive persistence-time start. |
| createdTo | query | No | {"$ref":"#/components/schemas/Instant"}. Inclusive persistence-time end; start <= end. |
| userId | query | No | {"$ref":"#/components/schemas/Id"}. AGENT/ADMIN may select an author within own organization. USER may omit or supply own ID; other ID gives 403 without lookup. Foreign/absent author for AGENT/ADMIN produces no matching rows. |

### getReport: GET /reports/{id}

Owner: Developer 2. Approved transport; implementation gates still apply.

Authorization: USER: own non-deleted reports. AGENT/ADMIN: any non-deleted report in own organization.

Retrieve a report

Request: No body. Success: 200, ReportResponse. Documented HTTP statuses: 200, 400, 401, 403, 404, 429, 500, 503.

| Parameter | In | Required | Schema/rules |
| --- | --- | --- | --- |
| id | path | Yes | {"$ref":"#/components/schemas/Id"}. Resource ID; never an authorization credential. |

### updateReport: PATCH /reports/{id}

Owner: Developer 2. Approved transport; implementation gates still apply.

Authorization: Original author or ADMIN, within own active organization; AGENT cannot mutate another author's report.

Required JSON version plus at least one editable field. Corrections only; new observation creates a new report. Invalidate affected AI inputs atomically. Additional AI inputs require developers 2/3 coordination. Preserve human confirmation for unrelated edits.

Request: application/json UpdateReportRequest. Success: 200, ReportResponse. Documented HTTP statuses: 200, 400, 401, 403, 404, 409, 415, 429, 500, 503.

| Parameter | In | Required | Schema/rules |
| --- | --- | --- | --- |
| id | path | Yes | {"$ref":"#/components/schemas/Id"}. Resource ID; never an authorization credential. |

### deleteReport: DELETE /reports/{id}

Owner: Developer 2. Approved transport; implementation gates still apply.

Authorization: ADMIN within own active organization.

Atomically set deletedAt and advance version. Preserve historical links and image reference. Repeated delete returns 404; hidden/deleted resources are not disclosed.

Request: No body. Success: 204, no body. Documented HTTP statuses: 204, 400, 401, 403, 404, 409, 429, 500, 503.

| Parameter | In | Required | Schema/rules |
| --- | --- | --- | --- |
| id | path | Yes | {"$ref":"#/components/schemas/Id"}. Resource ID; never an authorization credential. |
| version | query | Yes | {"$ref":"#/components/schemas/Version"}. Required expected report version; no DELETE body. |

### getReportImage: GET /reports/{id}/image

Owner: Developer 2. Approved transport; implementation gates still apply.

Authorization: USER: own non-deleted reports. AGENT/ADMIN: any non-deleted report in own organization.

Stream the image after authorization; no public storage URL/key. Frontend uses bearer-authenticated fetch and a local blob URL. Use private,no-store caching.

Request: No body. Success: 200, image/jpeg, image/png or image/webp bytes. Documented HTTP statuses: 200, 400, 401, 403, 404, 429, 500, 503.

| Parameter | In | Required | Schema/rules |
| --- | --- | --- | --- |
| id | path | Yes | {"$ref":"#/components/schemas/Id"}. Resource ID; never an authorization credential. |

### replaceReportImage: PUT /reports/{id}/image

Owner: Developer 2. Approved transport; implementation gates still apply.

Authorization: Original author or ADMIN, within own active organization; AGENT cannot mutate another author's report.

Required multipart version text part is a base-10 nonnegative safe integer. Clear four AI output fields and surfaceType/confirmedAt, set PENDING and increment version atomically. Dispatch after commit. Keep old image until commit succeeds.

Request: multipart/form-data ImageReplacement. Success: 200, ReportResponse. Documented HTTP statuses: 200, 400, 401, 403, 404, 409, 413, 415, 429, 500, 503.

| Parameter | In | Required | Schema/rules |
| --- | --- | --- | --- |
| id | path | Yes | {"$ref":"#/components/schemas/Id"}. Resource ID; never an authorization credential. |

### confirmReportSurface: PUT /reports/{id}/surface-confirmation

Owner: Developer 2. Approved transport; implementation gates still apply.

Authorization: Only the original author of the non-deleted report in own active organization, regardless of role.

Required JSON version. No ADMIN override for other authors. Server sets confirmedAt with surfaceType. Allowed in every AI status, including UNKNOWN classification. No unconfirm operation.

Request: application/json ConfirmSurfaceRequest. Success: 200, ReportResponse. Documented HTTP statuses: 200, 400, 401, 403, 404, 409, 415, 429, 500, 503.

| Parameter | In | Required | Schema/rules |
| --- | --- | --- | --- |
| id | path | Yes | {"$ref":"#/components/schemas/Id"}. Resource ID; never an authorization credential. |

### getReportAnalysis: GET /reports/{id}/analysis

Owner: Developer 2. Approved transport; implementation gates still apply.

Authorization: USER: own non-deleted reports. AGENT/ADMIN: any non-deleted report in own organization.

FAILED is a successful read of failed analysis, not a 503. Polling cadence/backoff requires developers 1/3 coordination. No persisted error text or job ID.

Request: No body. Success: 200, AnalysisResponse. Documented HTTP statuses: 200, 400, 401, 403, 404, 429, 500, 503.

| Parameter | In | Required | Schema/rules |
| --- | --- | --- | --- |
| id | path | Yes | {"$ref":"#/components/schemas/Id"}. Resource ID; never an authorization credential. |

### retryReportAnalysis: POST /reports/{id}/analysis

Owner: Developer 2. Approved transport; implementation gates still apply.

Authorization: Original author or ADMIN, within own active organization; AGENT cannot mutate another author's report.

Required JSON version. Only FAILED -> PENDING; other states give 409 INVALID_STATE_TRANSITION. Clear old AI fields, preserve human confirmation, advance version and dispatch current input after commit. Developer 3 executes; developer 2 persists.

Request: application/json RetryAnalysisRequest. Success: 202, AnalysisResponse. Documented HTTP statuses: 202, 400, 401, 403, 404, 409, 415, 429, 500, 503.

| Parameter | In | Required | Schema/rules |
| --- | --- | --- | --- |
| id | path | Yes | {"$ref":"#/components/schemas/Id"}. Resource ID; never an authorization credential. |

### createMeasurementRequest: POST /measurement-requests

Owner: Developer 2. Approved transport; implementation gates still apply.

Authorization: AGENT or ADMIN within own active organization.

Server sets requestedBy, organizationId, BROADCAST, PENDING and assignedTo=null. Creation requires assignmentType=BROADCAST; assignedTo must be omitted or null. Direct assignment is rejected with 400 VALIDATION_FAILED. Optional sourceReportId must be visible, non-deleted and own-organization, otherwise generic 404. Missing NotificationService does not block creation and is logged without request data. When available, notifications join the creation transaction and failures roll back all writes. Historical INDIVIDUAL requests retain their existing lifecycle and permissions.

Request: application/json CreateMeasurementRequest. Success: 201, MeasurementRequestResponse. Documented HTTP statuses: 201, 400, 401, 403, 404, 415, 429, 500, 503. Location: /api/v1/measurement-requests/{id}.

### listMeasurementRequests: GET /measurement-requests

Owner: Developer 2. Approved transport; implementation gates still apply.

Authorization: All roles: own assigned requests and available PENDING BROADCAST requests within own organization. AGENT/ADMIN: all own-organization requests.

List visible measurement requests

Request: No body. Success: 200, MeasurementRequestPage. Documented HTTP statuses: 200, 400, 401, 403, 429, 500, 503.

| Parameter | In | Required | Schema/rules |
| --- | --- | --- | --- |
| page | query | No | {"type":"integer","minimum":0,"maximum":2147483647,"default":0}. Zero-based page index 0..2147483647 (Spring Data PageRequest int). Calculate offset = (long) page * size with checked long arithmetic; the JPA offset must not exceed 2147483647. Reject unsupported page/size/offset ranges with 400 VALIDATION_FAILED before querying; do not truncate or wrap. |
| size | query | No | {"type":"integer","minimum":1,"maximum":100,"default":20}. Reject values outside 1..100. |
| sort | query | No | {"type":"string","enum":["createdAt,asc","createdAt,desc","id,asc","id,desc"],"default":"createdAt,desc"}. One field,direction pair. Append id in the same direction as a deterministic tie-breaker unless sorting by id. |
| status | query | No | {"$ref":"#/components/schemas/MeasurementRequestStatus"}. Optional status. |
| assignmentType | query | No | {"$ref":"#/components/schemas/AssignmentType"}. Optional assignment type. |

### getMeasurementRequest: GET /measurement-requests/{id}

Owner: Developer 2. Approved transport; implementation gates still apply.

Authorization: All roles: own assigned requests and available PENDING BROADCAST requests within own organization. AGENT/ADMIN: all own-organization requests.

Keep historical sourceReportId/resultReportId, but never embed deleted report contents. A report link can return 404 even when the request is visible.

Request: No body. Success: 200, MeasurementRequestResponse. Documented HTTP statuses: 200, 400, 401, 403, 404, 429, 500, 503.

| Parameter | In | Required | Schema/rules |
| --- | --- | --- | --- |
| id | path | Yes | {"$ref":"#/components/schemas/Id"}. Resource ID; never an authorization credential. |

### acceptMeasurementRequest: POST /measurement-requests/{id}/accept

Owner: Developer 2. Approved transport; implementation gates still apply.

Authorization: INDIVIDUAL: designated active recipient only. BROADCAST: first active claimant within own organization.

No body/client assignee. Atomically PENDING -> IN_PROGRESS; server assigns broadcast claimant. Concurrent losing claim gives 409 without disclosing winner. An already claimed same-organization broadcast may give generic 409 to an otherwise eligible claimant; this confers no read access afterwards.

Request: No body. Success: 200, MeasurementRequestResponse. Documented HTTP statuses: 200, 400, 401, 403, 404, 409, 429, 500, 503.

| Parameter | In | Required | Schema/rules |
| --- | --- | --- | --- |
| id | path | Yes | {"$ref":"#/components/schemas/Id"}. Resource ID; never an authorization credential. |

### completeMeasurementRequest: POST /measurement-requests/{id}/complete

Owner: Developer 2. Approved transport; implementation gates still apply.

Authorization: Assigned user only within own active organization; request must be IN_PROGRESS.

No existing resultReportId or report version input. Lock/check request, insert fresh assignee-owned report and set COMPLETED/resultReportId/completedAt in one database transaction. Losing race rolls back insertion and cleans staged storage. Return report PENDING snapshot; dispatch AI only after commit.

Request: multipart/form-data ReportUpload. Success: 201, CompleteMeasurementResponse. Documented HTTP statuses: 201, 400, 401, 403, 404, 409, 413, 415, 429, 500, 503. Location: /api/v1/reports/{newReportId}.

| Parameter | In | Required | Schema/rules |
| --- | --- | --- | --- |
| id | path | Yes | {"$ref":"#/components/schemas/Id"}. Resource ID; never an authorization credential. |

### cancelMeasurementRequest: POST /measurement-requests/{id}/cancel

Owner: Developer 2. Approved transport; implementation gates still apply.

Authorization: Request creator or ADMIN within own active organization.

No body. Atomically PENDING/IN_PROGRESS -> CANCELLED. COMPLETED/CANCELLED terminal. Preserve assignedTo and source reference; resultReportId/completedAt remain null. No reassignment/reopening.

Request: No body. Success: 200, MeasurementRequestResponse. Documented HTTP statuses: 200, 400, 401, 403, 404, 409, 429, 500, 503.

| Parameter | In | Required | Schema/rules |
| --- | --- | --- | --- |
| id | path | Yes | {"$ref":"#/components/schemas/Id"}. Resource ID; never an authorization credential. |

### queryAgent: POST /agent/queries

Owner: Developer 3. Approved transport; implementation gates still apply.

Authorization: AGENT or ADMIN within own active organization.

The first implementation answers questions about average hourly forecast precipitation for one supported town from the start of the current forecast hour to midnight in Europe/Stockholm. It uses SMHI and returns an empty reportIds array. Report questions require report API integration.

No history persistence, external actions or autonomous orders. reportIds must be validated, actually used, accessible non-deleted own-organization reports; empty array allowed. Recheck access/deletion before return. Spring AI Tool Calling may retrieve scoped data internally. Grounding, limits, timeout and output details require developer 3 review.

Request: application/json AgentQueryRequest. Success: 200, AgentQueryResponse. Documented HTTP statuses: 200, 400, 401, 403, 415, 429, 500, 503.

### getWeather: GET /weather

Owner: Developer 3. **Provisional; do not integrate before review.**

Authorization: Provisional: authenticated active roles; final role policy requires developers 3/4 review.

NOT integration-ready. Candidate forecast validity time forecastAt; Celsius, mm/hour precipitation, m/s wind. Nullable measurements never imply zero. SMHI product, coverage, selection, availability and error mapping must be verified by developer 3. No provider capabilities asserted.

Request: No body. Success: 200, WeatherResponse. Documented HTTP statuses: 200, 400, 401, 403, 429, 500, 503.

| Parameter | In | Required | Schema/rules |
| --- | --- | --- | --- |
| latitude | query | Yes | {"$ref":"#/components/schemas/Latitude"}. Requested latitude. |
| longitude | query | Yes | {"$ref":"#/components/schemas/Longitude"}. Requested longitude. |

## DTO catalogue

These are transport definitions, not entity classes. Object properties not listed are rejected on input. Required means the property must be present; nullable is separate. Response nullable fields are present as null. Optional input fields default only where stated. Omitted description, sourceReportId and broadcast assignedTo become null at creation. All response timestamps and identities are supplied by the server.

Shared primitive and enum constraints:

| Schema | Definition |
| --- | --- |
| Id | {"type":"integer","format":"int64","minimum":1,"maximum":9007199254740991} |
| Version | {"type":"integer","format":"int64","minimum":0,"maximum":9007199254740991} |
| Instant | {"type":"string","format":"date-time","pattern":"Z$","description":"ISO 8601 UTC instant ending in Z; Java Instant."} |
| Latitude | {"type":"number","minimum":-90,"maximum":90} |
| Longitude | {"type":"number","minimum":-180,"maximum":180} |
| SnowDepth | {"type":"number","minimum":0,"maximum":9999.99,"multipleOf":0.01,"description":"Manually measured centimetres; Java BigDecimal. Reject supplied values with more than two fractional decimal places rather than rounding. Lexical decimal scale must also be checked by the application; multipleOf alone cannot distinguish 1.230 from 1.23. Maximum is a storage bound, not a plausibility limit."} |
| Role | {"type":"string","enum":["USER","AGENT","ADMIN"]} |
| SurfaceType | {"type":"string","enum":["LOOSE_SNOW","PACKED_SNOW","SLUSH","ICE","WET_ASPHALT","DRY_ASPHALT","UNKNOWN"]} |
| AiStatus | {"type":"string","enum":["PENDING","PROCESSING","COMPLETED","FAILED"]} |
| AssignmentType | {"type":"string","enum":["INDIVIDUAL","BROADCAST"]} |
| MeasurementRequestStatus | {"type":"string","enum":["PENDING","IN_PROGRESS","COMPLETED","CANCELLED"]} |
| Email | {"type":"string","maxLength":255,"format":"email","minLength":1,"description":"Trim surrounding whitespace before validation; case-insensitive lookup and global uniqueness consistent with lower(email). Canonical case and Unicode normalization require developer 4 review. Never remove dots or plus tags."} |
| Name | {"type":"string","maxLength":100,"minLength":1,"pattern":"\\S","description":"Nonblank name; no silent truncation."} |
| Description | {"type":["string","null"],"maxLength":1000,"description":"Optional report text. Null clears it; empty or whitespace-only text is allowed and preserved."} |
| Password | {"type":"string","minLength":1,"writeOnly":true,"description":"Never trim, normalize, log or return passwords. Existing passwords shorter than 8 Unicode code points remain valid for login and currentPassword. The application enforces the BCrypt limit of 72 UTF-8 bytes separately from character length."} |
| NewPassword | {"$ref":"#/components/schemas/Password","type":"string","minLength":8,"description":"At least 8 Unicode code points and at most 72 UTF-8 bytes. No character composition requirements. Either length violation returns HTTP 400 VALIDATION_FAILED."} |
| Image | {"type":"string","format":"binary","description":"Exactly one decoded JPEG, PNG or WebP file. 10 MB means 10000000 file bytes excluding multipart framing. Validate content, not just extension or supplied MIME. Server-enforced byte limit, not a JSON string length. The shared ImageValidator verifies the declared media type, structure and decoded pixels. Each side is limited to 10000 pixels and the image to 25000000 pixels.","x-maxBytes":10000000} |

### OrganizationSummary



| Field | Required | Schema and constraints |
| --- | --- | --- |
| id | Yes | {"$ref":"#/components/schemas/Id"} |
| name | Yes | {"type":"string","maxLength":255} |

### CurrentUserResponse



| Field | Required | Schema and constraints |
| --- | --- | --- |
| id | Yes | {"$ref":"#/components/schemas/Id"} |
| email | Yes | {"$ref":"#/components/schemas/Email"} |
| firstName | Yes | {"$ref":"#/components/schemas/Name"} |
| lastName | Yes | {"$ref":"#/components/schemas/Name"} |
| role | Yes | {"$ref":"#/components/schemas/Role"} |
| organization | Yes | {"$ref":"#/components/schemas/OrganizationSummary"} |
| avatarUpdatedAt | Yes | {"anyOf":[{"$ref":"#/components/schemas/Instant"},{"type":"null"}]} |

### UserResponse



| Field | Required | Schema and constraints |
| --- | --- | --- |
| id | Yes | {"$ref":"#/components/schemas/Id"} |
| organizationId | Yes | {"$ref":"#/components/schemas/Id"} |
| email | Yes | {"$ref":"#/components/schemas/Email"} |
| firstName | Yes | {"$ref":"#/components/schemas/Name"} |
| lastName | Yes | {"$ref":"#/components/schemas/Name"} |
| role | Yes | {"$ref":"#/components/schemas/Role"} |
| enabled | Yes | {"type":"boolean"} |
| createdAt | Yes | {"$ref":"#/components/schemas/Instant"} |
| updatedAt | Yes | {"$ref":"#/components/schemas/Instant"} |

### LoginRequest



| Field | Required | Schema and constraints |
| --- | --- | --- |
| email | Yes | {"$ref":"#/components/schemas/Email"} |
| password | Yes | {"$ref":"#/components/schemas/Password"} |

### SessionResponse



| Field | Required | Schema and constraints |
| --- | --- | --- |
| sessionId | Yes | {"type":"string","format":"uuid"} |
| accessToken | Yes | {"type":"string","minLength":1} |
| tokenType | Yes | {"type":"string","const":"Bearer"} |
| expiresAt | Yes | {"$ref":"#/components/schemas/Instant"} |
| sessionExpiresAt | Yes | {"$ref":"#/components/schemas/Instant"} |

Login and refresh return the stable sessionId matching JWT sid, the access token deadline in expiresAt and the immutable session deadline in sessionExpiresAt.

### CreateUserRequest



| Field | Required | Schema and constraints |
| --- | --- | --- |
| email | Yes | {"$ref":"#/components/schemas/Email"} |
| password | Yes | {"$ref":"#/components/schemas/NewPassword"} |
| firstName | Yes | {"$ref":"#/components/schemas/Name"} |
| lastName | Yes | {"$ref":"#/components/schemas/Name"} |
| role | Yes | {"$ref":"#/components/schemas/Role"} |
| enabled | No | {"type":"boolean","default":true} |

### UpdateUserRequest



| Field | Required | Schema and constraints |
| --- | --- | --- |
| email | No | {"$ref":"#/components/schemas/Email"} |
| firstName | No | {"$ref":"#/components/schemas/Name"} |
| lastName | No | {"$ref":"#/components/schemas/Name"} |
| role | No | {"$ref":"#/components/schemas/Role"} |
| enabled | No | {"type":"boolean"} |

Minimum property count: 1.

### CreateReportRequest



| Field | Required | Schema and constraints |
| --- | --- | --- |
| latitude | Yes | {"$ref":"#/components/schemas/Latitude"} |
| longitude | Yes | {"$ref":"#/components/schemas/Longitude"} |
| snowDepthCm | Yes | {"$ref":"#/components/schemas/SnowDepth"} |
| description | No | {"$ref":"#/components/schemas/Description"} |

### UpdateReportRequest



| Field | Required | Schema and constraints |
| --- | --- | --- |
| version | Yes | {"$ref":"#/components/schemas/Version"} |
| latitude | No | {"$ref":"#/components/schemas/Latitude"} |
| longitude | No | {"$ref":"#/components/schemas/Longitude"} |
| snowDepthCm | No | {"$ref":"#/components/schemas/SnowDepth"} |
| description | No | {"$ref":"#/components/schemas/Description"} |

Minimum property count: 2.

### ConfirmSurfaceRequest



| Field | Required | Schema and constraints |
| --- | --- | --- |
| version | Yes | {"$ref":"#/components/schemas/Version"} |
| surfaceType | Yes | {"$ref":"#/components/schemas/SurfaceType"} |

### RetryAnalysisRequest



| Field | Required | Schema and constraints |
| --- | --- | --- |
| version | Yes | {"$ref":"#/components/schemas/Version"} |

### ReportUpload



| Field | Required | Schema and constraints |
| --- | --- | --- |
| report | Yes | {"$ref":"#/components/schemas/CreateReportRequest"} |
| image | Yes | {"$ref":"#/components/schemas/Image"} |

### AvatarUpload

| Field | Required | Schema and constraints |
| --- | --- | --- |
| image | Yes | {"$ref":"#/components/schemas/Image"} |

### ImageReplacement



| Field | Required | Schema and constraints |
| --- | --- | --- |
| version | Yes | {"$ref":"#/components/schemas/Version"} |
| image | Yes | {"$ref":"#/components/schemas/Image"} |

### AnalysisResponse



| Field | Required | Schema and constraints |
| --- | --- | --- |
| reportId | Yes | {"$ref":"#/components/schemas/Id"} |
| version | Yes | {"$ref":"#/components/schemas/Version"} |
| aiStatus | Yes | {"$ref":"#/components/schemas/AiStatus"} |
| aiSurfaceType | Yes | {"anyOf":[{"$ref":"#/components/schemas/SurfaceType"},{"type":"null"}]} |
| aiAnalysis | Yes | {"type":["string","null"]} |
| aiModel | Yes | {"type":["string","null"],"maxLength":100} |
| aiAnalyzedAt | Yes | {"anyOf":[{"$ref":"#/components/schemas/Instant"},{"type":"null"}]} |

Cross-field validation: [{"if":{"properties":{"aiStatus":{"const":"COMPLETED"}}},"then":{"properties":{"aiSurfaceType":{"$ref":"#/components/schemas/SurfaceType"},"aiAnalyzedAt":{"$ref":"#/components/schemas/Instant"}}}}].

### ReportResponse



| Field | Required | Schema and constraints |
| --- | --- | --- |
| id | Yes | {"$ref":"#/components/schemas/Id"} |
| organizationId | Yes | {"$ref":"#/components/schemas/Id"} |
| userId | Yes | {"$ref":"#/components/schemas/Id"} |
| latitude | Yes | {"$ref":"#/components/schemas/Latitude"} |
| longitude | Yes | {"$ref":"#/components/schemas/Longitude"} |
| snowDepthCm | Yes | {"$ref":"#/components/schemas/SnowDepth"} |
| description | Yes | {"$ref":"#/components/schemas/Description"} |
| surfaceType | Yes | {"anyOf":[{"$ref":"#/components/schemas/SurfaceType"},{"type":"null"}]} |
| confirmedAt | Yes | {"anyOf":[{"$ref":"#/components/schemas/Instant"},{"type":"null"}]} |
| aiStatus | Yes | {"$ref":"#/components/schemas/AiStatus"} |
| aiSurfaceType | Yes | {"anyOf":[{"$ref":"#/components/schemas/SurfaceType"},{"type":"null"}]} |
| aiAnalysis | Yes | {"type":["string","null"]} |
| aiModel | Yes | {"type":["string","null"],"maxLength":100} |
| aiAnalyzedAt | Yes | {"anyOf":[{"$ref":"#/components/schemas/Instant"},{"type":"null"}]} |
| createdAt | Yes | {"$ref":"#/components/schemas/Instant"} |
| updatedAt | Yes | {"$ref":"#/components/schemas/Instant"} |
| editedAt | Yes | Nullable Instant. Last manual content correction. Null on creation and for existing rows; changed metadata, replacement images and changes to an already confirmed classification set it. Initial or unchanged confirmation, unchanged metadata, AI analysis, retries and status changes preserve it. updatedAt behavior is unchanged. |
| version | Yes | {"$ref":"#/components/schemas/Version"} |

Cross-field validation: [{"if":{"properties":{"aiStatus":{"const":"COMPLETED"}}},"then":{"properties":{"aiSurfaceType":{"$ref":"#/components/schemas/SurfaceType"},"aiAnalyzedAt":{"$ref":"#/components/schemas/Instant"}}}},{"if":{"properties":{"surfaceType":{"type":"null"}}},"then":{"properties":{"confirmedAt":{"type":"null"}}},"else":{"properties":{"confirmedAt":{"$ref":"#/components/schemas/Instant"}}}}].

### CreateMeasurementRequest



| Field | Required | Schema and constraints |
| --- | --- | --- |
| assignmentType | Yes | {"type":"string","const":"BROADCAST"} |
| assignedTo | No | {"type":"null"} |
| sourceReportId | No | {"anyOf":[{"$ref":"#/components/schemas/Id"},{"type":"null"}]} |
| latitude | Yes | {"$ref":"#/components/schemas/Latitude"} |
| longitude | Yes | {"$ref":"#/components/schemas/Longitude"} |
| message | Yes | {"type":"string","maxLength":1000,"minLength":1,"pattern":"\\S"} |

Direct assignment and non-null assignedTo are rejected.

### MeasurementRequestResponse



| Field | Required | Schema and constraints |
| --- | --- | --- |
| id | Yes | {"$ref":"#/components/schemas/Id"} |
| organizationId | Yes | {"$ref":"#/components/schemas/Id"} |
| requestedBy | Yes | {"$ref":"#/components/schemas/Id"} |
| assignedTo | Yes | {"anyOf":[{"$ref":"#/components/schemas/Id"},{"type":"null"}]} |
| assignmentType | Yes | {"$ref":"#/components/schemas/AssignmentType"} |
| sourceReportId | Yes | {"anyOf":[{"$ref":"#/components/schemas/Id"},{"type":"null"}]} |
| resultReportId | Yes | {"anyOf":[{"$ref":"#/components/schemas/Id"},{"type":"null"}]} |
| latitude | Yes | {"$ref":"#/components/schemas/Latitude"} |
| longitude | Yes | {"$ref":"#/components/schemas/Longitude"} |
| message | Yes | {"type":"string","maxLength":1000,"minLength":1,"pattern":"\\S"} |
| status | Yes | {"$ref":"#/components/schemas/MeasurementRequestStatus"} |
| createdAt | Yes | {"$ref":"#/components/schemas/Instant"} |
| updatedAt | Yes | {"$ref":"#/components/schemas/Instant"} |
| completedAt | Yes | {"anyOf":[{"$ref":"#/components/schemas/Instant"},{"type":"null"}]} |

Cross-field validation: [{"if":{"properties":{"status":{"const":"COMPLETED"}}},"then":{"properties":{"assignedTo":{"$ref":"#/components/schemas/Id"},"resultReportId":{"$ref":"#/components/schemas/Id"},"completedAt":{"$ref":"#/components/schemas/Instant"}}},"else":{"properties":{"resultReportId":{"type":"null"},"completedAt":{"type":"null"}}}},{"if":{"properties":{"assignmentType":{"const":"INDIVIDUAL"}}},"then":{"properties":{"assignedTo":{"$ref":"#/components/schemas/Id"}}}},{"if":{"properties":{"assignmentType":{"const":"BROADCAST"},"status":{"const":"PENDING"}}},"then":{"properties":{"assignedTo":{"type":"null"}}}},{"if":{"properties":{"status":{"const":"IN_PROGRESS"}}},"then":{"properties":{"assignedTo":{"$ref":"#/components/schemas/Id"}}}}].

### CompleteMeasurementResponse



| Field | Required | Schema and constraints |
| --- | --- | --- |
| measurementRequest | Yes | {"$ref":"#/components/schemas/MeasurementRequestResponse"} |
| report | Yes | {"$ref":"#/components/schemas/ReportResponse"} |

### AgentQueryRequest



| Field | Required | Schema and constraints |
| --- | --- | --- |
| question | Yes | {"type":"string","minLength":1,"maxLength":500,"pattern":"\\S"} |

### AgentQueryResponse



| Field | Required | Schema and constraints |
| --- | --- | --- |
| answer | Yes | {"type":"string","minLength":1} |
| reportIds | Yes | {"type":"array","items":{"$ref":"#/components/schemas/Id"},"uniqueItems":true} |
| generatedAt | Yes | {"$ref":"#/components/schemas/Instant"} |

### WeatherResponse

Candidate only, not a claim that SMHI supplies these fields. Celsius, precipitation mm/hour, wind m/s. forecastAt is validity time, not fetch/issue time. Null means unavailable, never zero. Developer 3 must verify product, coverage, parameter mapping, precipitation period/statistic and forecast selection before integration. **Provisional candidate.**

| Field | Required | Schema and constraints |
| --- | --- | --- |
| latitude | Yes | {"$ref":"#/components/schemas/Latitude"} |
| longitude | Yes | {"$ref":"#/components/schemas/Longitude"} |
| temperatureC | Yes | {"type":["number","null"]} |
| precipitationMmPerHour | Yes | {"type":["number","null"],"minimum":0} |
| windSpeedMps | Yes | {"type":["number","null"],"minimum":0} |
| description | Yes | {"type":["string","null"]} |
| forecastAt | Yes | {"$ref":"#/components/schemas/Instant"} |
| source | Yes | {"type":"string","const":"SMHI"} |

### UserPage



| Field | Required | Schema and constraints |
| --- | --- | --- |
| items | Yes | {"type":"array","items":{"$ref":"#/components/schemas/UserResponse"}} |
| page | Yes | {"type":"integer","minimum":0,"maximum":2147483647} |
| size | Yes | {"type":"integer","minimum":1,"maximum":100} |
| totalElements | Yes | {"type":"integer","minimum":0,"maximum":9007199254740991} |
| totalPages | Yes | {"type":"integer","minimum":0,"maximum":2147483647,"description":"Page count 0..2147483647, compatible with Spring Data Page.getTotalPages(). Calculate the ceiling of totalElements / size using integer long arithmetic; reject an unrepresentable page count with 400 VALIDATION_FAILED rather than clamp or overflow."} |

### ReportPage



| Field | Required | Schema and constraints |
| --- | --- | --- |
| items | Yes | {"type":"array","items":{"$ref":"#/components/schemas/ReportResponse"}} |
| page | Yes | {"type":"integer","minimum":0,"maximum":2147483647} |
| size | Yes | {"type":"integer","minimum":1,"maximum":100} |
| totalElements | Yes | {"type":"integer","minimum":0,"maximum":9007199254740991} |
| totalPages | Yes | {"type":"integer","minimum":0,"maximum":2147483647,"description":"Page count 0..2147483647, compatible with Spring Data Page.getTotalPages(). Calculate the ceiling of totalElements / size using integer long arithmetic; reject an unrepresentable page count with 400 VALIDATION_FAILED rather than clamp or overflow."} |

### MeasurementRequestPage



| Field | Required | Schema and constraints |
| --- | --- | --- |
| items | Yes | {"type":"array","items":{"$ref":"#/components/schemas/MeasurementRequestResponse"}} |
| page | Yes | {"type":"integer","minimum":0,"maximum":2147483647} |
| size | Yes | {"type":"integer","minimum":1,"maximum":100} |
| totalElements | Yes | {"type":"integer","minimum":0,"maximum":9007199254740991} |
| totalPages | Yes | {"type":"integer","minimum":0,"maximum":2147483647,"description":"Page count 0..2147483647, compatible with Spring Data Page.getTotalPages(). Calculate the ceiling of totalElements / size using integer long arithmetic; reject an unrepresentable page count with 400 VALIDATION_FAILED rather than clamp or overflow."} |

### FieldError



| Field | Required | Schema and constraints |
| --- | --- | --- |
| field | Yes | {"type":"string"} |
| code | Yes | {"type":"string"} |
| message | Yes | {"type":"string"} |

### Problem



| Field | Required | Schema and constraints |
| --- | --- | --- |
| type | Yes | {"type":"string","format":"uri-reference"} |
| title | Yes | {"type":"string"} |
| status | Yes | {"type":"integer","minimum":400,"maximum":599} |
| detail | Yes | {"type":"string"} |
| instance | Yes | {"type":"string","format":"uri-reference"} |
| code | Yes | {"type":"string","enum":["VALIDATION_FAILED","CURRENT_PASSWORD_INVALID","INVALID_REQUEST","INVALID_IMAGE","UNAUTHENTICATED","INVALID_CREDENTIALS","ACCESS_DENIED","RESOURCE_NOT_FOUND","REPORT_VERSION_CONFLICT","INVALID_STATE_TRANSITION","RECIPIENT_NOT_ELIGIBLE","EMAIL_UNAVAILABLE","ACTIVE_ADMIN_REQUIRED","IMAGE_TOO_LARGE","UNSUPPORTED_MEDIA_TYPE","RATE_LIMITED","INTERNAL_ERROR","SERVICE_UNAVAILABLE"]} |
| errors | No | {"type":"array","items":{"$ref":"#/components/schemas/FieldError"}} |

Cross-field rules also apply in service validation: COMPLETED analysis requires aiSurfaceType and aiAnalyzedAt; surfaceType/confirmedAt are both null or both present; completed requests require an assignee, new resultReportId and completedAt; all other statuses have null completion fields. Individual requests always have an assignee; pending broadcasts have none; in-progress requests have one. sourceReportId and resultReportId, when both present, differ. Cross-reference ownership, fresh-result creation and non-finite numeric rejection are application/database rules not fully expressible in these JSON schemas.

## JSON examples

Examples are synthetic, use no real credentials and do not promise a token lifetime or provider data. Each heading names the exact schema. The agent's report IDs stand for accessible reports in the synthetic organization; production IDs must be grounded and validated. Weather is an explicitly provisional shape with unavailable fields shown as null.

### Example: OrganizationSummary

```json
{
  "id": 1,
  "name": "Example municipality"
}
```

### Example: CurrentUserResponse

```json
{
  "id": 7,
  "email": "alex@example.invalid",
  "firstName": "Alex",
  "lastName": "Lind",
  "role": "USER",
  "organization": {
    "id": 1,
    "name": "Example municipality"
  },
  "avatarUpdatedAt": null
}
```

### Example: UserResponse

```json
{
  "id": 7,
  "organizationId": 1,
  "email": "alex@example.invalid",
  "firstName": "Alex",
  "lastName": "Lind",
  "role": "USER",
  "enabled": true,
  "createdAt": "2026-12-02T12:30:00Z",
  "updatedAt": "2026-12-02T12:30:00Z"
}
```

### Example: LoginRequest

```json
{
  "email": "alex@example.invalid",
  "password": "Example-only-password-42!"
}
```

### Example: SessionResponse

```json
{
  "sessionId": "550e8400-e29b-41d4-a716-446655440000",
  "accessToken": "example-access-token-not-a-real-jwt",
  "tokenType": "Bearer",
  "expiresAt": "2026-12-02T12:40:00Z",
  "sessionExpiresAt": "2026-12-07T12:25:00Z"
}
```

### Example: CreateUserRequest

```json
{
  "email": "alex@example.invalid",
  "password": "Example-only-password-42!",
  "firstName": "Alex",
  "lastName": "Lind",
  "role": "USER"
}
```

### Example: UpdateUserRequest

```json
{
  "enabled": false
}
```

### Example: CreateReportRequest

```json
{
  "latitude": 59.3293,
  "longitude": 18.0686,
  "snowDepthCm": 12.5,
  "description": "Snow on the northbound lane."
}
```

### Example: UpdateReportRequest

```json
{
  "version": 2,
  "snowDepthCm": 13.25,
  "description": null
}
```

### Example: ConfirmSurfaceRequest

```json
{
  "version": 2,
  "surfaceType": "PACKED_SNOW"
}
```

### Example: RetryAnalysisRequest

```json
{
  "version": 4
}
```

### Example: AnalysisResponse

```json
{
  "reportId": 12,
  "version": 0,
  "aiStatus": "PENDING",
  "aiSurfaceType": null,
  "aiAnalysis": null,
  "aiModel": null,
  "aiAnalyzedAt": null
}
```

### Example: AnalysisResponse

```json
{
  "reportId": 12,
  "version": 2,
  "aiStatus": "COMPLETED",
  "aiSurfaceType": "LOOSE_SNOW",
  "aiAnalysis": "Loose snow is visible on the road.",
  "aiModel": null,
  "aiAnalyzedAt": "2026-12-02T12:30:00Z"
}
```

### Example: ReportResponse

```json
{
  "id": 12,
  "organizationId": 1,
  "userId": 7,
  "latitude": 59.3293,
  "longitude": 18.0686,
  "snowDepthCm": 12.5,
  "description": "Snow on the northbound lane.",
  "surfaceType": null,
  "confirmedAt": null,
  "aiStatus": "PENDING",
  "aiSurfaceType": null,
  "aiAnalysis": null,
  "aiModel": null,
  "aiAnalyzedAt": null,
  "editedAt": null,
  "createdAt": "2026-12-02T12:30:00Z",
  "updatedAt": "2026-12-02T12:30:00Z",
  "version": 0
}
```

### Example: CreateMeasurementRequest

```json
{
  "assignmentType": "BROADCAST",
  "assignedTo": null,
  "sourceReportId": 12,
  "latitude": 59.3293,
  "longitude": 18.0686,
  "message": "Measure the northbound lane again."
}
```

### Example: CreateMeasurementRequest

```json
{
  "assignmentType": "BROADCAST",
  "latitude": 59.3293,
  "longitude": 18.0686,
  "message": "Measure the northbound lane again."
}
```

### Example: MeasurementRequestResponse

```json
{
  "id": 31,
  "organizationId": 1,
  "requestedBy": 9,
  "assignedTo": 7,
  "assignmentType": "INDIVIDUAL",
  "sourceReportId": 12,
  "resultReportId": null,
  "latitude": 59.3293,
  "longitude": 18.0686,
  "message": "Measure the northbound lane again.",
  "status": "PENDING",
  "createdAt": "2026-12-02T12:30:00Z",
  "updatedAt": "2026-12-02T12:30:00Z",
  "completedAt": null
}
```

### Example: CompleteMeasurementResponse

```json
{
  "measurementRequest": {
    "id": 31,
    "organizationId": 1,
    "requestedBy": 9,
    "assignedTo": 7,
    "assignmentType": "INDIVIDUAL",
    "sourceReportId": 12,
    "resultReportId": 13,
    "latitude": 59.3293,
    "longitude": 18.0686,
    "message": "Measure the northbound lane again.",
    "status": "COMPLETED",
    "createdAt": "2026-12-02T12:30:00Z",
    "updatedAt": "2026-12-02T12:30:00Z",
    "completedAt": "2026-12-02T12:30:00Z"
  },
  "report": {
    "id": 13,
    "organizationId": 1,
    "userId": 7,
    "latitude": 59.3293,
    "longitude": 18.0686,
    "snowDepthCm": 12.5,
    "description": "Snow on the northbound lane.",
    "surfaceType": null,
    "confirmedAt": null,
    "aiStatus": "PENDING",
    "aiSurfaceType": null,
    "aiAnalysis": null,
    "aiModel": null,
    "aiAnalyzedAt": null,
    "editedAt": null,
    "createdAt": "2026-12-02T12:30:00Z",
    "updatedAt": "2026-12-02T12:30:00Z",
    "version": 0
  }
}
```

### Example: AgentQueryRequest

```json
{
  "question": "Hur mycket nederbörd väntas i genomsnitt per timme i Bergsviken resten av dagen?"
}
```

### Example: AgentQueryResponse

```json
{
  "answer": "SMHI väntar i genomsnitt 0,7 mm nederbörd per timme i Bergsviken från 8 december kl. 13:00 till midnatt.",
  "reportIds": [],
  "generatedAt": "2026-12-08T12:30:00Z"
}
```

### Example: WeatherResponse

```json
{
  "latitude": 59.3293,
  "longitude": 18.0686,
  "temperatureC": null,
  "precipitationMmPerHour": null,
  "windSpeedMps": null,
  "description": null,
  "forecastAt": "2026-12-02T13:00:00Z",
  "source": "SMHI"
}
```

### Example: UserPage

```json
{
  "items": [
    {
      "id": 7,
      "organizationId": 1,
      "email": "alex@example.invalid",
      "firstName": "Alex",
      "lastName": "Lind",
      "role": "USER",
      "enabled": true,
      "createdAt": "2026-12-02T12:30:00Z",
      "updatedAt": "2026-12-02T12:30:00Z"
    }
  ],
  "page": 0,
  "size": 20,
  "totalElements": 1,
  "totalPages": 1
}
```

### Example: ReportPage

```json
{
  "items": [
    {
      "id": 12,
      "organizationId": 1,
      "userId": 7,
      "latitude": 59.3293,
      "longitude": 18.0686,
      "snowDepthCm": 12.5,
      "description": "Snow on the northbound lane.",
      "surfaceType": null,
      "confirmedAt": null,
      "aiStatus": "PENDING",
      "aiSurfaceType": null,
      "aiAnalysis": null,
      "aiModel": null,
      "aiAnalyzedAt": null,
      "editedAt": null,
      "createdAt": "2026-12-02T12:30:00Z",
      "updatedAt": "2026-12-02T12:30:00Z",
      "version": 0
    }
  ],
  "page": 0,
  "size": 20,
  "totalElements": 1,
  "totalPages": 1
}
```

### Example: MeasurementRequestPage

```json
{
  "items": [
    {
      "id": 31,
      "organizationId": 1,
      "requestedBy": 9,
      "assignedTo": 7,
      "assignmentType": "INDIVIDUAL",
      "sourceReportId": 12,
      "resultReportId": null,
      "latitude": 59.3293,
      "longitude": 18.0686,
      "message": "Measure the northbound lane again.",
      "status": "PENDING",
      "createdAt": "2026-12-02T12:30:00Z",
      "updatedAt": "2026-12-02T12:30:00Z",
      "completedAt": null
    }
  ],
  "page": 0,
  "size": 20,
  "totalElements": 1,
  "totalPages": 1
}
```

### Example: FieldError

```json
{
  "field": "snowDepthCm",
  "code": "DECIMAL_SCALE",
  "message": "Use at most two decimal places."
}
```

### Example: Problem

```json
{
  "type": "about:blank",
  "title": "Bad Request",
  "status": 400,
  "detail": "Request validation failed.",
  "instance": "/api/v1/reports",
  "code": "VALIDATION_FAILED",
  "errors": [
    {
      "field": "snowDepthCm",
      "code": "DECIMAL_SCALE",
      "message": "Use at most two decimal places."
    }
  ]
}
```

## Multipart and version examples

AvatarUpload contains only the image file. The browser supplies the multipart boundary for FormData.

Report creation and request completion share ReportUpload. The report part has Content-Type: application/json. There must be exactly one image part; multiple files, repeated part names, absent image and extra fields are invalid. Do not send image as a JSON string or base64. ImageReplacement instead has a required version text part and exactly one image part. Successful image replacement returns the updated ReportResponse; no standalone upload/staging API is exposed.

The following wire sketches use placeholders for binary image bytes.

```http
PUT /api/v1/users/me/avatar HTTP/1.1
Authorization: Bearer <accessToken>
Content-Type: multipart/form-data; boundary=snowy-avatar

--snowy-avatar
Content-Disposition: form-data; name="image"; filename="profilbild.jpg"
Content-Type: image/jpeg

<binary JPEG bytes>
--snowy-avatar--
```

```http
POST /api/v1/reports HTTP/1.1
Authorization: Bearer <accessToken>
Content-Type: multipart/form-data; boundary=snowy-example

--snowy-example
Content-Disposition: form-data; name="report"
Content-Type: application/json

{"latitude":59.3293,"longitude":18.0686,"snowDepthCm":12.5,"description":"Snow on the northbound lane."}
--snowy-example
Content-Disposition: form-data; name="image"; filename="road.jpg"
Content-Type: image/jpeg

<actual JPEG file bytes>
--snowy-example--
```

For completion, use the same parts with POST /api/v1/measurement-requests/31/complete. There is no existing resultReportId and no expected report version: completion creates a new report. The response is 201 CompleteMeasurementResponse and Location points to the new report.

```http
PUT /api/v1/reports/12/image HTTP/1.1
Authorization: Bearer <accessToken>
Content-Type: multipart/form-data; boundary=snowy-image

--snowy-image
Content-Disposition: form-data; name="version"
Content-Type: text/plain

2
--snowy-image
Content-Disposition: form-data; name="image"; filename="road.webp"
Content-Type: image/webp

<actual WebP file bytes>
--snowy-image--
```

| Mutation | Expected version transport | Example |
| --- | --- | --- |
| PATCH /reports/{id} | JSON version | {"version":2,"description":null} |
| PUT /reports/{id}/surface-confirmation | JSON version | {"version":2,"surfaceType":"ICE"} |
| PUT /reports/{id}/image | Multipart version text part | 2 |
| DELETE /reports/{id} | Required version query; no body | /api/v1/reports/12?version=2 |
| POST /reports/{id}/analysis | JSON version | {"version":4} |

Create operations have no expected report version. Every listed mutation verifies the expected version atomically and increments it on success; AI mutations do the same internally. Response versions may already be superseded by subsequent asynchronous work, so clients must handle 409 even after a recent GET.

## Validation, pagination and geographic filtering

Validate syntax, types and scalar ranges before business transitions, with Spring validation/service checks in addition to PostgreSQL integrity constraints. Never silently truncate strings, round decimals or coerce strings to JSON numbers. Reject NaN and infinities, including nonstandard JSON or query values. Latitude is -90..90 and longitude -180..180 inclusive. Reject malformed/duplicate scalar query parameters and unsupported sort fields/directions with 400.

Email is trimmed around its edges before length/format validation and compared case-insensitively using the database's globally unique lower(email) semantics. Do not remove plus suffixes or dots. Canonical stored casing/Unicode normalization and exact email validator behavior require developer 4 review; they must not undermine the existing unique index. A collision, including another organization's email, returns generic 409 EMAIL_UNAVAILABLE without identifying the account. Count Unicode code points before hashing, without trimming or normalization. New passwords require at least 8 code points. Check the 72 UTF-8-byte limit separately. The 255-character hash column does not define the plaintext limit. Nonblank firstName/lastName (max 100), measurement message (max 1000), and agent question are application validation rules. Description is optional/nullable, max 1000, and preserves empty/whitespace text. No unapproved practical snow-depth or agent question-length limit is silently added. Operational request limits require coordination.

All collection operations use items, page, size, totalElements, totalPages. Defaults are page=0, size=20; size is 1..100. Page indexes are 0..2147483647, matching the nonnegative int accepted by Spring Data PageRequest; they do not use the JavaScript safe-integer maximum. totalElements remains 0..9007199254740991, while totalPages is 0..2147483647 to match Spring Data's int page count. An empty collection has items=[], totalElements=0, totalPages=0. Within supported pagination ranges, a page beyond the last is 200 with empty items and the requested page/size. Counts describe only rows visible to the caller under the same filters. No pagination bypass exposes another user's reports.

Validate page and size before constructing PageRequest. Calculate offset with Math.multiplyExact((long) page, (long) size), never int multiplication followed by a cast. The current JPA pagination path requires an int offset: reject offset > 2147483647 with 400 VALIDATION_FAILED before querying, even if page itself is valid. For example, page=107374182,size=20 gives offset=2147483640 and is representable; page=107374183,size=20 gives offset=2147483660 and must be rejected. Check conversions and next-page increments; never truncate, wrap, silently clamp or report an unsupported range as an empty page.

Calculate totalPages with integer long arithmetic as totalElements / size plus one when the remainder is nonzero. Reject a result above 2147483647 with 400 VALIDATION_FAILED rather than overflow or rely on a narrowing conversion; the caller must narrow filters or use a supported page size. Separate query-parameter schemas cannot express the page-times-size constraint, so application validation must enforce it. These pagination limits do not change numeric ID or report version limits.

Implementation references: [Spring Data PageRequest](https://docs.spring.io/spring-data/commons/docs/current/api/org/springframework/data/domain/PageRequest.html) accepts int page numbers; [Spring Data JPA PageableUtils](https://docs.spring.io/spring-data/jpa/docs/current/api/org/springframework/data/jpa/support/PageableUtils.html) documents conversion of long offsets to int for JPA methods.

Sorting is a single explicit field,direction pair from the endpoint's allowlist. Append id in the selected direction unless already sorting by id. Report defaults are createdAt DESC, id DESC; allowed primary fields are createdAt, id and snowDepthCm. User list additionally permits email/lastName. The request list permits createdAt/id. Unsupported values are 400, not arbitrary SQL expressions. String collation follows the configured database collation and must not be interpreted by the client as locale-independent ordering.

Report filters combine with AND and never replace role/organization/deleted checks. Bounding-box format is west,south,east,north (longitude,latitude,longitude,latitude), with four finite numbers, inclusive boundaries, west <= east and south <= north. Zero-width/height boxes are valid. Crossing the international date line is outside the MVP and returns 400. Depth bounds are inclusive and ordered; creation bounds are UTC instants, inclusive and ordered. surfaceType is human-confirmed, not AI-suggested. UNKNOWN matches an explicit classification, not null. The filter API has no implicit "unconfirmed" sentinel. USER may filter by self or omit userId; other userId gives 403 without lookup. AGENT/ADMIN filtering remains organization-scoped.

Frontend maps must request subsequent pages until exhausted, deduplicate by report ID, and cancel/discard outdated viewport requests. Never assume page zero is the entire map. Offset pagination is not a stable snapshot under concurrent inserts/edits; refresh the viewport after changes and do not claim perfect completeness from an old total. Every page uses the same bbox, filters and sort.

## Report lifecycle and image storage

A report is one manually measured observation: image, GPS and snowDepthCm are mandatory. POST creates an unconfirmed report with AI status PENDING. Human confirmation is a separate author-only operation. Editing corrects that observation; a later measurement requires a new report. ADMIN can correct another author's measurement/description or replace its image, but cannot confirm the human classification on that author's behalf. AI never estimates/replaces manual snow depth and never writes human classification.

Each report stores exactly one nonblank image reference, max 500 characters, internal to the backend. Store files outside PostgreSQL; no provider is assumed and no new dependency/table is approved. Supported decoded formats are JPEG, PNG and WebP, max 10 MB interpreted as 10000000 file bytes excluding multipart framing. Validate actual decodable image content as well as size; extension/MIME alone is insufficient. Unsupported format/media type returns 415; corrupt/mismatched image content returns 400 INVALID_IMAGE; excessive file size returns 413 IMAGE_TOO_LARGE. Configure total multipart request allowance to accommodate framing without weakening the per-file bound. Decode/resource protection implementation requires developer 2 review, not invented API fields.

Standard Java ImageIO does not normally include a WebP decoder out of the box. Developer 2 must verify decoding support in the deployed Java runtime; actual WebP content validation may require a separately approved dependency. JPEG, PNG and WebP remain required; do not weaken validation or silently remove WebP support. No dependency is installed or approved by this contract. The [Java 25 ImageIO standard plug-in list](https://docs.oracle.com/en/java/javase/25/docs/api/java.desktop/javax/imageio/package-summary.html) includes JPEG and PNG but not WebP. Decoder selection and dependency approval are implementation prerequisites, not changes to supported API media types.

For create, completion and replacement: validate authorization/input, stage a validated image under a fresh opaque key, then perform the short database transaction with final authorization/concurrency checks. Never hold a database transaction open while calling Gemini. Store the durable image reference only once the upload is available. If upload fails, create/update no database row and return sanitized 503 when temporary (500 for unexpected internal failure). If the database transaction rolls back or loses a race, delete only the staged object owned by that attempt. Never delete an existing referenced object as rollback cleanup.

For replacement, retain the previous image until the new reference commits. In the same versioned report mutation clear aiSurfaceType, aiAnalysis, aiModel, aiAnalyzedAt, surfaceType and confirmedAt, set PENDING and update updatedAt/version. Start new analysis after commit. Only after commit may the old unreferenced object be considered for cleanup. A cleanup failure after a successful commit does not turn a successful report mutation into a retryable failure.

Object storage and PostgreSQL are not one atomic transaction. Developer 2 must define staging identity, cleanup retries, a conservative age/grace rule and reconciliation for crashes between upload/commit/cleanup, without new schema tables. Check reports.image_key, users.avatar_key and in-flight work before deleting an orphan; never delete all old objects blindly. Soft-deleted report references are still references and their files are not orphans. Retention/permanent deletion is outside the MVP. A missing object behind an otherwise visible report is a storage failure, not permission to leak an internal key or bypass authorization.

Soft deletion uses ADMIN-only DELETE, setting deletedAt with version protection. Exclude deleted reports from ordinary GET/list/count/map/image/analysis/agent paths. Retain source/result references on measurement requests. Historical links may show an ID and a neutral unavailable message when report GET returns 404; never embed cached deleted content or infer publicly whether it was deleted or unauthorized. There is no restore, includeDeleted, deleted-content endpoint or physical DELETE.

## Report concurrency and asynchronous AI

Use existing reports.version with JPA @Version. All report mutations, including AI transitions, confirmation, image replacement and soft deletion, update updatedAt and atomically compare/increment version. Native/bulk writes must explicitly preserve this behavior. Return 409 REPORT_VERSION_CONFLICT for a supplied stale version after authorization. Frontend fetches the latest report before offering a new update; never automatically replay an old payload against a freshly read version. There is no last-write-wins override.

Automatic workflow:

1. Persist validated image reference and new report with PENDING, null AI output and null human confirmation. Commit.
2. Return 201 with the committed PENDING snapshot, without waiting for Gemini. Dispatch asynchronous work after commit; the database may advance before the client polls.
3. Claim PENDING -> PROCESSING conditionally, increment version and carry the resulting processing version, report ID, organization and input snapshot into the attempt.
4. Execute image analysis outside the transaction using Spring AI/Gemini. No AI snow-depth estimation. Analyze only authorized/current report input.
5. Store COMPLETED or FAILED only if organization, report ID, expected processing version, PROCESSING and deletedAt IS NULL still match; advance version/updatedAt again. COMPLETED requires aiSurfaceType and aiAnalyzedAt; aiAnalysis/aiModel remain nullable. A failed attempt carries no invented durable error/job fields.
6. Frontend polls GET analysis. Author may manually confirm in every status, including PENDING, PROCESSING and FAILED. UNKNOWN is a real classification; null means none. AI writes never change surfaceType/confirmedAt.

FAILED -> PENDING is the public retry, with the caller's expected version and report-edit authorization. Concurrent retry accepts at most one matching version/state; no endpoint accepts arbitrary status. Image replacement automatically returns the report to PENDING and invalidates outstanding work. Other changes to agreed AI input likewise invalidate old output; developers 2/3 must enumerate inputs and their human reconfirmation consequences before implementing them. Do not clear human confirmation for unrelated edits.

Discard stale results completely. Never reload the newest version and apply an old payload to it. Two workers must not both claim the same PENDING version; older attempts cannot overwrite newer runs. A confirmation/unrelated correction can advance the shared version while AI is running, so even otherwise valid image output can be rejected.

Recovery is required, not optional: post-commit dispatch failure, executor rejection, timeout, provider quota, process restart and rejected stale writes must not leave PENDING/PROCESSING work permanently stranded. Reconciliation must inspect current state and, with conditional version/state checks, requeue a fresh current-input attempt or mark failed. Never reuse discarded output, revive a deleted report or overwrite an active newer attempt. Recovery must be bounded and restart-safe using existing status/version/timestamps; updatedAt is not a dedicated processing-start time and changes during unrelated edits. Agree execution timeout, retry/backoff limits, stale detection grace, restart scan, in-memory attempt coordination and deactivation behavior before deployment. No persistent job table, message broker, WebSockets or extra migration is permitted. Async failure never invalidates successful report creation.

## Measurement request lifecycle and transactions

Allowed transitions only:

| From | Action | To | Actor |
| --- | --- | --- | --- |
| PENDING | accept | IN_PROGRESS | Designated individual recipient or first eligible broadcast claimant |
| PENDING | cancel | CANCELLED | Creator or ADMIN |
| IN_PROGRESS | complete with new report | COMPLETED | Assigned user only |
| IN_PROGRESS | cancel | CANCELLED | Creator or ADMIN |

COMPLETED and CANCELLED are terminal. No reassignment or reopening. If an assignee is disabled, an active creator or ADMIN can cancel and create a replacement; never automatically rewrite assignments. A disabled organization cannot use protected operations until enabled again; history remains.

Create only BROADCAST without an assignee (omitted or null). Existing INDIVIDUAL requests remain unchanged. Active users in the same organization, including newly activated users, may see and claim an available broadcast.

Creation does not depend on AssigneeEligibility. Claiming and completion still require the current active identity and organization. Coordinate identity checks and locking with concurrent deactivation. NotificationService is optional only when absent; an available implementation participates in the creation transaction and propagates failures. No delayed delivery or backfill is promised for requests created without notifications.

Requests have no version column. Atomic conditional updates or row locks enforce acceptance and state changes. Concurrent broadcast acceptance has exactly one winner. Conflicting state transitions return generic 409 INVALID_STATE_TRANSITION. Retry after a lost accept response should GET when visible to discover the current state; repeated accept is not another assignment. Other users' claims do not grant future read access.

Completion stages the required image, then checks/locks the IN_PROGRESS request and authenticated assignee, inserts a fresh report owned by that assignee in the same organization, and updates request status/resultReportId/completedAt in one database transaction. Return 201 with both committed representations, new report PENDING and Location for the report. Never accept a client resultReportId or reuse the source/historical report. Completion/cancellation races and concurrent completions must leave at most one committed result report; losing inserts roll back and staged files are cleaned. Start AI only after successful commit. There is no general request version parameter.

Users and organizations also have no version columns. Their changes are not protected by report locking. Developer 4 must coordinate administrative transaction/locking policy and deactivation races; no transport-level stale-write guarantee is invented for these resources.

## AI agent and provisional SMHI weather

The AI agent is synchronous question/answer for AGENT/ADMIN, with question input and answer, reportIds, generatedAt output. No conversation persistence. Developer 3 may use Spring AI Tool Calling for scoped retrieval. Never accept a model-supplied organization as authority; tool access uses server CurrentUser. Filter deleted reports and recheck returned references before responding. Never fabricate reportIds: return an empty array when no reports support the answer, or fail safely if grounding cannot be established. Recommendations support human decisions and must not dispatch crews or trigger external actions.

The agent response shape is fixed; grounding strategy, supported question scope, maximum input/output, timeout, prompt handling and reference validation details still need developer 3 review. Quota errors can return 429; temporary provider failures 503. They do not change report state.

GET /weather accepts finite latitude/longitude. SMHI is the selected provider. The candidate WeatherResponse has echoed requested coordinates, nullable temperatureC (degrees Celsius), precipitationMmPerHour (mm/hour), windSpeedMps (metres/second), nullable description, required forecastAt (forecast validity instant in UTC) and source=SMHI. Null is unavailable, not zero or clear weather. An all-null example illustrates absence, not promised provider coverage. The candidate does not include issue/fetch timestamps or a stored weather table.

**Weather is provisional.** Developer 3 must verify the SMHI product, geographic coverage, nearest-grid mapping, variables actually supplied, precipitation rate versus accumulation period/statistic, forecast-time selection, description derivation, caching/freshness and partial/unavailable-data behavior. If no valid forecast instant exists, do not manufacture one; agree an error mapping before implementation. Developers 3/4 must finalize endpoint role policy (candidate: all authenticated active roles). Do not promise these nullable fields are available from SMHI, or silently change their units to fit a provider response.

## HTTP statuses and standardized errors

Use Spring ProblemDetail serialized as application/problem+json. Required fields: type, title, status, detail, instance and extension code; optional errors is an array of field/code/message. Use about:blank as type for these generic status problems, a stable status title and sanitized instance path. Clients branch on code, not English detail text. Do not copy secret-bearing query strings into instance. No SQL constraint names, stack traces, passwords, JWTs, storage keys, raw provider errors or cross-organization details are returned.

| Status | Meaning |
| --- | --- |
| 200 OK | Successful read/update, synchronous agent/weather response, read of FAILED AI status |
| 201 Created | Persisted user/report/request or completed request with new report |
| 202 Accepted | Accepted FAILED analysis retry; not completion of AI work |
| 204 No Content | Successful own-password change or soft deletion; no response body |
| 400 Bad Request | Malformed/missing/unknown input, invalid validation/enum/range/decimal/image content |
| 401 Unauthorized | Missing/expired/invalid token, inactive identity, or generic failed login |
| 403 Forbidden | Known active caller lacks permission; no foreign resource disclosure |
| 404 Not Found | Missing, hidden, foreign or soft-deleted resource |
| 409 Conflict | Stale report version, conflicting state, ineligible recipient, unavailable email, or an update or deletion that would remove the last enabled ADMIN across active organizations |
| 413 Content Too Large | File exceeds 10000000 bytes or multipart request exceeds 11000000 bytes |
| 415 Unsupported Media Type | Unsupported request/part content type or image format |
| 429 Too Many Requests | Caller throttling/provider quota for synchronous operation |
| 500 Internal Server Error | Unexpected sanitized internal failure |
| 503 Service Unavailable | Temporary dependency/storage failure before operation success |

401 responses from login and protected endpoints include `WWW-Authenticate: Bearer`. `POST /auth/refresh` and `POST /auth/logout` return 401 `UNAUTHENTICATED` without this header. The login 429 requires Retry-After in seconds. Other 429 responses and 503 responses may include Retry-After seconds when known. A committed report remains a successful creation even if subsequent analysis fails. Do not return an error suggesting a safe retry merely because post-commit dispatch/cleanup failed.

| Stable code | HTTP | Meaning |
| --- | --- | --- |
| VALIDATION_FAILED | 400 | DTO/parameter constraints; optional field errors |
| CURRENT_PASSWORD_INVALID | 400 | Current password does not match or exceeds the 72 UTF-8-byte limit; response does not disclose password data |
| INVALID_REQUEST | 400 | Malformed JSON/multipart, unexpected fields/body or duplicate scalar inputs |
| INVALID_IMAGE | 400 | Invalid or corrupt image content |
| UNAUTHENTICATED | 401 | Protected request cannot authenticate |
| INVALID_CREDENTIALS | 401 | Generic login failure |
| ACCESS_DENIED | 403 | Operation/filter not permitted |
| RESOURCE_NOT_FOUND | 404 | Resource not visible or absent |
| REPORT_VERSION_CONFLICT | 409 | Expected report version differs |
| INVALID_STATE_TRANSITION | 409 | Request transition or analysis retry conflicts |
| RECIPIENT_NOT_ELIGIBLE | 409 | Recipient missing/inactive/foreign, without revealing which |
| EMAIL_UNAVAILABLE | 409 | Global case-insensitive email conflict without account details |
| ACTIVE_ADMIN_REQUIRED | 409 | An operation would disable, downgrade or soft-delete the last enabled ADMIN across all enabled organizations |
| IMAGE_TOO_LARGE | 413 | File or request exceeds byte limit |
| UNSUPPORTED_MEDIA_TYPE | 415 | Unsupported content type/format |
| RATE_LIMITED | 429 | Rate/quota limitation |
| INTERNAL_ERROR | 500 | Unexpected internal failure |
| SERVICE_UNAVAILABLE | 503 | Temporary dependency failure |

Field errors use transport names (for example snowDepthCm or report.snowDepthCm for multipart). Initial stable field-code vocabulary: REQUIRED, TYPE, RANGE, DECIMAL_SCALE, LENGTH, BLANK, ENUM, FORMAT, UNKNOWN_FIELD. It is not a list of Java exception class names. Login and authorization failures must not expose detailed account validation errors.

Resource creation has no general persistent idempotency mechanism. After a lost POST response, a retry can create another report, account attempt or request; frontend must reconcile visible state and ask the user before resubmitting uncertain creation. Same-request completion is protected by terminal state/atomic transaction, so a retry cannot create a second result, but returns 409 and requires reading the request to learn the result. A repeated report edit with an old version conflicts.

## Database enforcement boundary and mapping

| Source | Database-enforced facts | Application responsibility |
| --- | --- | --- |
| V1 organizations | Identity BIGINT, name max 255, enabled and timestamps | Active-organization enforcement; manual provisioning; no organization API |
| V2 users | Required organization FK, role enum, lower(email) global unique index, email/hash max 255, names max 100, composite organization/id target | Authentication/hash handling, hierarchy, email normalization, account activation and organization-scoped administration |
| V3 reports | Required image_key, coordinates, NUMERIC(6,2), enums, paired confirmation fields, AI completion fields, nonnegative version and organization/author composite FK | Required valid image bytes, correct author, author-only confirmation, decimal rejection instead of DB rounding, all access rules, optimistic locking, AI recovery, soft-delete filtering |
| V4 measurement_requests | Composite references, allowed enums, assignment/completion checks, distinct source/result IDs | Allowed transitions, active recipients, single claimant, fresh assignee-owned report in same transaction, visibility/cancellation rules |
| V6 indexes | Existing scoped query indexes | Always apply role/org/deleted filters; B-tree bounding-box filtering without PostGIS; evaluate performance later |
| V7 user avatar | ck_users_avatar pairs nullable avatar_key and avatar_updated_at and rejects blank keys | Authorize own access, validate and store bytes, serialize replacements and clean up after commit |
| V8 user soft deletion | `ck_users_deleted_disabled` requires `enabled=false` when `users.deleted_at` is set | Clear account details, preserve historical links and remove the previous avatar after commit |
| V9 login_attempts | 32-byte primary key, failure count 0–3 and consistent timestamps | Serialize attempts per key, commit failures before responding and remove expired counters in batches |

Transport names map directly to snake_case columns except organization summary, page wrappers and computed response aggregates. reports.userId is user_id; request requestedBy/assignedTo are requested_by/assigned_to. No client selects those server-authority fields; assignedTo is accepted only as null at creation. Internal reports.image_key, users.avatar_key and password_hash never leave the backend. The internal deleted_at timestamps are omitted from DTOs. Deleted reports and deleted administrative users are excluded from their respective resource responses. Required created_at/updated_at defaults exist in the database; the application updates updated_at on subsequent changes. No timestamp triggers are introduced.

Java enum values must exactly match migrations: Role USER/AGENT/ADMIN; SurfaceType LOOSE_SNOW/PACKED_SNOW/SLUSH/ICE/WET_ASPHALT/DRY_ASPHALT/UNKNOWN; AiStatus PENDING/PROCESSING/COMPLETED/FAILED; AssignmentType INDIVIDUAL/BROADCAST; MeasurementRequestStatus PENDING/IN_PROGRESS/COMPLETED/CANCELLED. Null classification is separate from UNKNOWN. No new status such as QUEUED or EXPIRED is permitted.

FKs use restrictive deletion policies; soft deletion preserves request history. No unique resultReportId constraint exists: fresh-result-per-completion is a transaction/service guarantee. PostgreSQL does not enforce the JavaScript safe-integer bound, activation/role authorization, allowed transitions, atomic claiming, valid image existence or proper version increments. The API cannot rely on integrity tests to prove these behaviors.

## Package ownership and shared Java boundaries

These are coordination targets under se.lernia.snowy, not Java files created in this phase. Keep existing application/configuration classes; agree these new package boundaries before feature work. Each domain entity, repository, enum and DTO has one owner. Consumers reuse public service contracts rather than creating duplicate representations of the same Java domain model. TypeScript transport types are developer 1's counterparts, not additional Java DTO owners.

| Package / boundary | Owner | Types and responsibilities |
| --- | --- | --- |
| report; report.dto | D2 | Report entity/repository/service/controller; SurfaceType, AiStatus; CreateReportRequest, UpdateReportRequest, ReportResponse, ConfirmSurfaceRequest, RetryAnalysisRequest; request multipart binding |
| image | D2 | ImageStorageService, staged-image/internal image-access types and storage implementation; validation and cleanup |
| measurement; measurement.dto | D2 | MeasurementRequest entity/repository/service/controller; AssignmentType, MeasurementRequestStatus; CreateMeasurementRequest, MeasurementRequestResponse, CompleteMeasurementResponse |
| api; api.error | D2 | PageResponse<T>, ProblemDetail mapping, ApiErrorCode, FieldError; common validation/status conventions |
| ai; ai.dto | D3 | ImageAnalysisService/execution/recovery; AnalysisResponse mapping coordinated with D2; ImageAnalysisResult; AgentQueryRequest/Response; AI agent and Tool Calling |
| weather; weather.dto | D3 | WeatherService, provisional WeatherResponse and SMHI adapter |
| security | D4 | JWT/security integration, CurrentUser, CurrentUserProvider, Role; authentication DTOs |
| auth | D4 | CurrentUserController, UserProfileService, UserAvatarController, UserAvatarService, CurrentUserResponse, OrganizationSummary |
| user; user.dto; organization | D4 | User/Organization entities and repositories, user administration; UserResponse, user request DTOs |
| frontend/src/services/api.ts and feature UI/types | D1 | API client/types, React forms, GPS/camera, Leaflet pages, AI display, measurement request UI |

Schema primitives Id/Version/Instant/SnowDepth do not mandate wrapper classes: use Long/Instant/BigDecimal. Paginated schemas are concrete OpenAPI views of PageResponse<T>, not five competing pagination implementations. ReportUpload, ImageReplacement and AvatarUpload are multipart binding contracts, not persisted entities. Developer 3 owns AnalysisResponse; developer 2 owns its HTTP read/retry endpoints and composes that agreed DTO. This boundary must not create another Report entity/repository in the AI package.

Proposed shared interfaces and data flow (signatures/names finalized jointly, behavior fixed):

| Interface / internal type | Owner | Consumer and invariant |
| --- | --- | --- |
| CurrentUserProvider.requireCurrentUser() -> CurrentUser | D4 | All backend domains; trusted current userId, organizationId and effective Role after active checks |
| ReportService | D2 | Controllers and measurement completion; all queries/commands enforce scoped authorization, report version and deletion |
| ReportAnalysisPersistence / AnalysisWork | D2 | D3 claims work and conditionally completes/fails it; carries reportId, organizationId, expected processing version and current input snapshot; no stale write after reload |
| ImageStorageService / authorized internal image handle | D2 | D2 storage lifecycle and D3 read access; D3 gets scoped bytes/stream through backend, never client-supplied storage keys or unrestricted filesystem access |
| ImageAnalysisService / ImageAnalysisResult | D3 | D2 schedules only after commit; result uses D2 SurfaceType and optional text/model; D2 controls report writes and authoritative timestamps |
| MeasurementRequestService | D2 | Completion uses the report creation workflow inside the same transaction, not an independently committing report API call |
| WeatherService and AgentQueryService | D3 | Scoped backend integrations; no persistent weather/conversation schema added |

D2/D3 must coordinate image snapshot lifetime, AI start/claim version, execution/dispatch failure, conditional persistence and recovery. D2/D4 must coordinate CurrentUser access, same-transaction active-identity checks, deactivation locking order and transactional notification recipient checks. D1/all backend developers must freeze operation IDs, numeric types/nullability, version placement, multipart encoding, sorting, errors and examples together. D4 owns identity and organization entities; D2 must not introduce copies to bypass integration. Shared error handling must also cover D4 security/filter failures, not only MVC controller exceptions.

## Frontend integration requirements

Use bearer headers on protected fetches; multipart FormData must let the browser supply the outer boundary and attach report as an application/json Blob only for ReportUpload. AvatarUpload contains only image. Do not set a bare multipart Content-Type without its boundary. Add exactly one image. Render images via authorized fetch/blob URLs, clean them on logout and do not cache private images across users. CORS implementation must allow Authorization/Content-Type and configured origin/methods, expose Location/Retry-After if consumed, and permit necessary preflight without treating it as a new business endpoint. Only the authentication operations above use cookies.

Display human surface separately from AI suggestion and label AI as advisory. Allow author manual confirmation even when AI fails or is pending. After report image replacement clear displayed human/AI values using the returned DTO and resume polling. Stop polling on unmount/logout/401/404 and back off on 429/503; cadence remains coordination work. Treat version conflicts as a review/reload interaction, not an automatic overwrite. Do not display controls solely from stale JWT claims; use current identity and handle server denials. Use all pages for maps, validate safe integers and preserve omitted versus explicit-null PATCH fields. Never reuse an earlier report to complete a new measurement request.

## Implementation order and integration milestones

1. Contract review: D1–D4 resolve provisional weather and coordination items below; freeze shared DTO/enums/error shapes and package owners. No functionality is implemented by this documentation task.
2. Identity/common foundation: D4 implements security/identity/user/organization; D2 implements shared paging/errors and coordinates security exception mapping. Dependency additions (including absent Spring Security) require separate approval.
3. Reporting: D2 implements report persistence/image lifecycle/versioned operations and filters; D1 integrates forms/map/basic manual confirmation without depending on AI availability.
4. AI integration: D3 implements execution and D2 persistence boundary, with after-commit dispatch and recovery tested before enabling automatic analysis. D1 integrates polling.
5. Measurement requests: D2 implements atomic lifecycle and completion. D4 provides active identity checks and the optional notification implementation. D1 integrates the request UI. Verify concurrent eligibility changes and rollback.
6. Agent/weather: D3 validates SMHI mapping and grounding and finalizes provisional details with D1/D4, then implements approved DTOs and failures.
7. End-to-end integration: execute the tests below, validate OpenAPI with a full validator when available, and review runtime behavior against both documents. No commit/push/deployment follows from this contract alone.

## Required future integration tests

These are test requirements, not tests claimed as executed here.

- Authentication: expiration/signature errors; no public registration, session rotation and replay checks; disabled user/organization blocked with still-valid JWT; role changes effective; hash/password never in output; server logout revokes the session and outstanding JWTs.
- Isolation: each role across two organizations for IDs, images, analysis, agent tools, user lookup, recipients, filters/counts and historical links; spoofed identity/role/organization fields rejected.
- Report validation: missing/multiple image; 10 MB boundary; corrupted/spoofed formats; JPEG/PNG/WebP; finite GPS boundaries; negative/too-large/over-precision depth; null/UNKNOWN separation; string limits; unsafe integer rejection; unknown/PATCH nullable fields.
- Reports: independent new measurement creation; author vs ADMIN edits; author-only confirmation even for ADMIN; manual confirmation in every AI status; soft deletion excludes all data/image/AI paths while preserving references.
- Concurrency: every mutation checks version; native AI updates increment; two same-version updates have one winner; image replacement versus confirmation/AI/deletion; stale payload cannot be applied after reloading current version; no unbounded PROCESSING after unrelated edits.
- Storage: upload failure before persistence; database rollback after upload; replacement retains old file until commit; failed cleanup and process crash reconciliation; no deletion of referenced/soft-deleted/in-flight objects.
- AI: return 201 PENDING without awaiting Gemini; after-commit-only dispatch; completed field invariants; failures/quota/timeout/restarts; duplicate attempts and stale writes; retry FAILED only; recovery bounded and does not revive deleted reports or overwrite human values.
- Requests: own/available/all role visibility; individual recipient-only accept; many concurrent broadcast claims yield one winner; all terminal-state violations return 409; creator/ADMIN cancellation; disabled assignee replacement via cancel/new request.
- Completion: fresh assigned-author report and required image in one transaction; reject supplied resultReportId; completion/complete and complete/cancel races leave at most one result; rollback/staged cleanup and no prematurely scheduled analysis.
- User administration: globally case-insensitive email collision without disclosure; immutable organization; restricted picker fields; concurrent last-ADMIN protection across enabled organizations, returning `ACTIVE_ADMIN_REQUIRED` when an operation would deactivate, downgrade or delete the last enabled ADMIN. Verify self-deletion denial, identical 404s, email reuse, retained history, avatar cleanup after commit, JWT rejection and exclusion from administration including PATCH reactivation.
- Filtering: inclusive bbox and depth/time intervals; invalid order/date-line crossing; human vs AI filters; deterministic sort; safe paging bounds; map pagination under concurrent inserts.
- Agent/weather: no fabricated/cross-organization/deleted references or autonomous actions; synchronous provider failures; verified SMHI units/timestamps/nulls and coverage after provider review.
- Transport: examples and actual DTO serialization match OpenAPI, response statuses/Location, ProblemDetail from security and controllers, correct multipart part media types and CORS preflight.

## MVP exclusions and remaining coordination decisions

Excluded: public crowdsourcing/registration, global organization API/SYSTEM_ADMIN, membership transfers, unapproved password-reset/revocation features, permanent deletion/restoration/automated retention, observation/audit history, reassignment/reopening, reuse of result reports, PostGIS/date-line-crossing queries, persistent AI jobs/chat history/weather tables, message brokers/WebSockets, external push/email/SMS, autonomous dispatch/work-order management and general persistent idempotency. No new migrations or dependencies are part of these documents.

| Decision / gate | Owners | Required resolution |
| --- | --- | --- |
| JWT and password-change lifecycle | D4, D1 | [Session lifecycle](#browser-sessions) implemented with session binding changes pending. |
| User administration races | D4 | Resolved: concurrent ADMIN updates and deletions use a transaction-scoped PostgreSQL advisory lock and the last enabled ADMIN check is global across enabled organizations; disabling, downgrading or deleting the last one returns 409 `ACTIVE_ADMIN_REQUIRED`. |
| Email normalization | D4 | Canonical case/Unicode/validator alignment with lower(email), retaining documented trimming/global uniqueness |
| AI input and recovery | D2/D3, D1 | Extra inputs and invalidation, timeouts/backoff/retries/restart detection, updatedAt limitations, in-memory attempt coordination, deactivation behavior, polling cadence |
| Image lifecycle | D2/D3 | Storage provider, decoding limits, staging/orphan grace/retry/reconciliation, image lifetime while analysis runs; no new dependency/table assumed |
| SMHI weather | D3/D4/D1 | Verify actual product/coverage/fields/units/time selection/nullable and error semantics; confirm role access before integrating provisional endpoint |
| AI agent detail | D3/D1 | Grounding and reference validation, question/answer limits, timeout/error handling; retain fixed simple response shape |
| Shared boundaries | All | Final package/interface signatures, conditional AI writes and transactional recipient checks; only one owner per entity/enum/repository/DTO |
| Historical presentation | D1/D2 | Neutral unavailable-link text and private cache invalidation; never embed deleted content |

Java 25, existing Spring Boot/React/plain CSS structure, Flyway-only changes and Hibernate validate continue to govern later implementation.

## Documentation verification record

Documentation-only verification on 2026-12-03:

- Parsed openapi.yaml using its JSON-compatible YAML syntax; checked 20 paths, 29 unique operation IDs, all operation owners/security declarations and Markdown method/path/status/schema parity.
- Checked 48 reusable schemas and 406 local references. Existing local Ajv 6.15.0 validated the compatible JSON Schema subset with references adapted in memory; 331 example checks (including 32 Markdown examples and repeated response examples) and 27 invalid-input schema probes passed.
- Compared all five enum sets, 56 database column names, 50 directly mapped DTO fields, relevant lengths/nullability and key integrity rules against V1–V6. Nullable classification enums fit VARCHAR(30). Reviewed organization/authentication/business enforcement boundaries against AGENTS.md and database-model.md.
- Confirmed AGENTS.md, database-model.md and V1–V6 remain byte-for-byte unchanged. Git status contained only the two new documentation files; tracked-file diff was empty. Git whitespace checks reported no whitespace diagnostics, and direct checks found no trailing whitespace or missing final newline. No-index comparison exit 1 denotes the added files, not a whitespace error.
- Full OpenAPI 3.1 meta-schema/tool validation was unavailable locally. Ajv subset/example checks and structural assertions are not a substitute for full OpenAPI validation, HTTP runtime tests, image decoding, lexical BigDecimal validation, database execution or concurrency tests. No dependencies were installed and no database data was accessed. No application tests, build, commit or push were performed.

Before implementation, review the provisional areas and use an approved full OpenAPI 3.1 validator when available. This record does not claim that any API functionality exists or has passed runtime tests.
