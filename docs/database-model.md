# Snowy MVP database specification

## Purpose and scope

Snowy is an internal municipal winter road reporting application. This document establishes the eight-table model for PostgreSQL, including organization isolation, manual measurements, AI-assisted classification, measurement requests, individual notifications, login rate limiting and authentication sessions. Flyway V1 through V11 define the schema in the repository.

The original model includes notification organization isolation. V7 adds an optional avatar reference and timestamp to the existing users table. V8 adds `users.deleted_at` and the `ck_users_deleted_disabled` constraint for user soft deletion. V9 adds the [login attempt table](#login-attempts). V10 adds the nullable `reports.edited_at` timestamp for tracking manual report edits. V11 adds [authentication sessions](#authentication-sessions).

Public crowdsourcing, public self-registration, automatic snow-removal dispatch, full work order management, external push services, PostGIS, permanent deletion, and automated retention policies are outside the MVP scope. Snow removal personnel are contacted manually.

## Repository inspection

Inspected the root `AGENTS.md`, repository file structure, backend configuration and dependencies, README, and frontend API helper. At the initial repository inspection:

- `backend/` contains the Spring Boot application and CORS configuration, with no domain entities, repositories, or report API implementation yet. Java 25 is configured in `backend/pom.xml`.
- `frontend/` contains a React/TypeScript application, plain CSS, and `src/services/api.ts`, currently providing a health check.
- `backend/src/main/resources/application.properties` already enables Flyway at `classpath:db/migration` and sets `spring.jpa.hibernate.ddl-auto=validate`.
- The migration directory was empty at the initial inspection. The current migration sequence appears below.
- No existing `docs/` specifications were present before this document was created. The README describes PostgreSQL 17; some Java instructions still refer to Java 21.

No live database or Flyway history was inspected. An empty migration directory does not prove that a deployed database is empty.

## Database conventions

Use PostgreSQL, English plural table names, and snake_case columns. The five original tables use identity-generated `BIGINT` primary keys. The `login_attempts` table uses the HMAC digest as its primary key. Flyway exclusively manages schema changes; Hibernate remains in `validate` mode. Timestamps use `TIMESTAMPTZ`. Image data lives outside PostgreSQL; reports store one required image reference and users can store one optional avatar reference.

In the tables below, **Required** means `NOT NULL`. A dash in the default column means no database default is specified. Every required `created_at` and `updated_at` has `DEFAULT CURRENT_TIMESTAMP`. The application manages `updated_at` on subsequent mutations, including asynchronous updates. Map all timestamps to Java `Instant`; use no timestamp triggers. Nullable event timestamps have no automatic default. The identity key choice between `GENERATED ALWAYS` and `BY DEFAULT` is a routine migration implementation detail.

## Table specifications

### organizations

Each organization represents one municipality.

| Column | PostgreSQL type | Required | Default | Key / meaning |
| --- | --- | --- | --- | --- |
| id | BIGINT identity | Yes | Identity | Primary key |
| name | VARCHAR(255) | Yes | — | Municipality name |
| enabled | BOOLEAN | Yes | true | Organization activation flag |
| created_at | TIMESTAMPTZ | Yes | CURRENT_TIMESTAMP | Creation instant |
| updated_at | TIMESTAMPTZ | Yes | CURRENT_TIMESTAMP | Last update instant |

Organization names are not specified as unique. A disabled organization blocks authentication and continued authorized operations for all its users, new measurement assignments, and broadcast notifications. Historical data is preserved.

### users

Every user belongs to exactly one organization. Administrators create municipal accounts; the system owner manually provisions each organization's initial administrator. Users can be activated and deactivated.

| Column | PostgreSQL type | Required | Default | Key / meaning |
| --- | --- | --- | --- | --- |
| id | BIGINT identity | Yes | Identity | Primary key |
| organization_id | BIGINT | Yes | — | Foreign key to organizations.id |
| email | VARCHAR(255) | Yes | — | Globally case-insensitive unique email |
| password_hash | VARCHAR(255) | Yes | — | Password hash or unusable technical replacement after deletion, never plaintext |
| first_name | VARCHAR(100) | Yes | — | First name |
| last_name | VARCHAR(100) | Yes | — | Last name |
| role | VARCHAR(20) | Yes | — | USER, AGENT, ADMIN |
| enabled | BOOLEAN | Yes | true | User activation flag |
| deleted_at | TIMESTAMPTZ | No | NULL | Server time of account soft deletion (V8) |
| avatar_key | VARCHAR(500) | No | NULL | Private storage key for the current avatar |
| avatar_updated_at | TIMESTAMPTZ | No | NULL | Server time of the last successful avatar upload or replacement |
| created_at | TIMESTAMPTZ | Yes | CURRENT_TIMESTAMP | Creation instant |
| updated_at | TIMESTAMPTZ | Yes | CURRENT_TIMESTAMP | Last update instant |

V7 leaves both avatar columns null for existing users. New accounts also start without an avatar. The shared `ImageStorageService` stores image bytes in private local storage or an S3-compatible bucket. PostgreSQL stores only the reference and update time. A successful upload updates `avatar_key`, `avatar_updated_at` and `updated_at` together. Other profile changes leave `avatar_updated_at` unchanged.

The service attempts to delete the previous object after commit. An uncertain commit or a failed cleanup can leave unused objects. Any future orphan cleanup must check both `users.avatar_key` and `reports.image_key`, including soft-deleted reports, and account for uploads in progress.

Email uniqueness is global as specified, rather than scoped to an organization. The model permits only one organization per user. Normalization and whitespace handling must be aligned with the case-insensitive uniqueness rule during service development.

#### User soft deletion (V8)

Ordinary PATCH deactivation leaves `deleted_at` null and retains the account fields, email reservation and avatar. The account can be reactivated. Existing accounts start with a null deletion timestamp, including those already disabled.

Only an ADMIN in the same active organization may soft-delete another account. Reject self-deletion. In the same transaction as the write, use the existing `ActiveAdminGuard` advisory lock and global last-active-ADMIN check across enabled organizations. Recheck authorization and lock the target before reading its avatar key or changing its state.

- Record `deleted_at`, set `enabled=false` and update `updated_at`. A deleted account must stay disabled and cannot authenticate, be reactivated or appear in administration, including inactive-account queries.
- Replace `first_name`, `last_name`, `email` and `password_hash` with non-personal technical values within the existing column limits. The password replacement must be unusable for authentication. The replacement email must satisfy the global unique index on `lower(email)` and free the original address for reuse after commit. A new account gets a new identity.
- Set `avatar_key` and `avatar_updated_at` to NULL together. Only after confirmed commit, attempt to delete the previous avatar object. Follow the existing replacement policy on cleanup failure, logging without storage keys and preserving the successful deletion. Retain the previous object on rollback or uncertain commit.
- Keep the user row, ID and organization membership. Preserve all references from `reports.user_id`, `measurement_requests.requested_by`, `measurement_requests.assigned_to` and `notifications.user_id`. Keep reports, report images, requests, source/result links and notifications intact. Do not reassign historical work.

Clearing account fields does not guarantee full anonymization of historical content. A retained identifier, free text, a photo or a measurement location may still identify the person.

### reports

Each row represents one measurement by its reporting user. Corrections may update that report; a new measurement creates a new row instead of overwriting history.

| Column | PostgreSQL type | Required | Default | Key / meaning |
| --- | --- | --- | --- | --- |
| id | BIGINT identity | Yes | Identity | Primary key |
| organization_id | BIGINT | Yes | — | Foreign key to organizations.id |
| user_id | BIGINT | Yes | — | Reporting user; foreign key to users.id |
| latitude | DOUBLE PRECISION | Yes | — | GPS latitude |
| longitude | DOUBLE PRECISION | Yes | — | GPS longitude |
| snow_depth_cm | NUMERIC(6,2) | Yes | — | Manually measured snow depth in centimetres |
| surface_type | VARCHAR(30) | No | — | Human-confirmed surface classification |
| description | VARCHAR(1000) | No | — | Report description |
| image_key | VARCHAR(500) | Yes | — | Reference to the required single image |
| ai_surface_type | VARCHAR(30) | No | — | AI-suggested surface classification |
| ai_analysis | TEXT | No | — | AI analysis stored directly on the report |
| ai_model | VARCHAR(100) | No | — | Model used for analysis |
| ai_status | VARCHAR(20) | Yes | — | PENDING, PROCESSING, COMPLETED, FAILED |
| ai_analyzed_at | TIMESTAMPTZ | No | — | AI analysis timestamp |
| confirmed_at | TIMESTAMPTZ | No | — | Human confirmation timestamp |
| created_at | TIMESTAMPTZ | Yes | CURRENT_TIMESTAMP | Creation instant |
| updated_at | TIMESTAMPTZ | Yes | CURRENT_TIMESTAMP | Last update instant |
| edited_at | TIMESTAMPTZ | No | NULL | Last manual content correction (V10); no historical backfill |
| deleted_at | TIMESTAMPTZ | No | — | Soft-deletion timestamp |
| version | BIGINT | Yes | 0 | JPA @Version optimistic-lock counter |

V10 adds nullable `reports.edited_at` without a default or backfill. Last manual content correction. Null on creation and for existing rows; changed metadata, replacement images and changes to an already confirmed classification set it. Initial or unchanged confirmation, unchanged metadata, AI analysis, retries and status changes preserve it. updatedAt behavior is unchanged.

Both classification columns accept `LOOSE_SNOW`, `PACKED_SNOW`, `SLUSH`, `ICE`, `WET_ASPHALT`, `DRY_ASPHALT`, and `UNKNOWN`. Null means no classification is recorded; `UNKNOWN` is an explicit classification, not a substitute for null.

Every report requires valid coordinates, a manual depth measurement, and one image. AI proposes a classification, which the reporting user confirms or corrects. AI values and human values remain separate. Saving must not wait for successful AI analysis. Users can manually classify and confirm regardless of AI status, including failures or quota limitations; confirmation must not require `ai_status = COMPLETED`. AI must never overwrite human-confirmed classification.

**Implementation guidance:** save a new report with `ai_status = PENDING`, null AI output, and null human confirmation unless classification is explicitly confirmed during creation. No database default for `ai_status` is approved by this specification. When `ai_status = COMPLETED`, `ai_surface_type` and `ai_analyzed_at` are required by `ck_reports_ai_completion`; the columns remain nullable for other AI statuses. This does not constrain human classification.

### measurement_requests

New requests use BROADCAST/PENDING with assigned_to NULL. INDIVIDUAL remains valid
for historical rows; direct assignment is no longer accepted by creation APIs. The
existing constraints and migrations remain unchanged. NotificationService absence
permits creation without notifications; an available implementation inserts them
atomically with the request. No backfill is promised.

AGENT and ADMIN users can request a measurement from a specific user or broadcast within their organization. All roles can perform requested measurements.

| Column | PostgreSQL type | Required | Default | Key / meaning |
| --- | --- | --- | --- | --- |
| id | BIGINT identity | Yes | Identity | Primary key |
| organization_id | BIGINT | Yes | — | Foreign key to organizations.id |
| requested_by | BIGINT | Yes | — | Requester; foreign key to users.id |
| assigned_to | BIGINT | No | — | Assignee; foreign key to users.id |
| assignment_type | VARCHAR(20) | Yes | — | INDIVIDUAL or BROADCAST |
| source_report_id | BIGINT | No | — | Optional originating report; foreign key to reports.id |
| result_report_id | BIGINT | No | — | Optional resulting report; foreign key to reports.id |
| latitude | DOUBLE PRECISION | Yes | — | Requested GPS latitude |
| longitude | DOUBLE PRECISION | Yes | — | Requested GPS longitude |
| message | VARCHAR(1000) | Yes | — | Measurement instructions |
| status | VARCHAR(20) | Yes | — | PENDING, IN_PROGRESS, COMPLETED, CANCELLED |
| created_at | TIMESTAMPTZ | Yes | CURRENT_TIMESTAMP | Creation instant |
| updated_at | TIMESTAMPTZ | Yes | CURRENT_TIMESTAMP | Last update instant |
| completed_at | TIMESTAMPTZ | No | — | Completion instant |

Individual requests require an assignee and may only be accepted by that user. All referenced users and reports must belong to the request's organization. Broadcasts target all active USER, AGENT, and ADMIN accounts within the same active organization. Exactly one eligible user can claim a broadcast; the claim atomically sets `assigned_to` and moves PENDING to IN_PROGRESS. Other recipients cannot claim it afterwards. Completion requires a new report created by the assignee in the same organization, persisted in the same transaction as request completion. `result_report_id` and `completed_at` must both be non-null for COMPLETED and both null for every other status.

### notifications

Notifications belong to individual recipients, each with an independent read status. When NotificationService is available, a broadcast measurement request generates individual notifications in the creation transaction. External push infrastructure is not required.

| Column | PostgreSQL type | Required | Default | Key / meaning |
| --- | --- | --- | --- | --- |
| id | BIGINT identity | Yes | Identity | Primary key |
| organization_id | BIGINT | Yes | — | Foreign key to organizations.id |
| user_id | BIGINT | Yes | — | Recipient; foreign key to users.id |
| measurement_request_id | BIGINT | No | — | Optional foreign key to measurement_requests.id |
| title | VARCHAR(255) | Yes | — | Notification title |
| message | VARCHAR(1000) | Yes | — | Notification text |
| read_at | TIMESTAMPTZ | No | — | Null means unread |
| created_at | TIMESTAMPTZ | Yes | CURRENT_TIMESTAMP | Creation instant |

Each notification belongs to an organization. Composite foreign keys enforce that its recipient and optional measurement request belong to that same organization. When NotificationService is available, each eligible broadcast recipient receives an individual notification with independent read status. Disabled users and users in disabled or other organizations must not receive new broadcast notifications.

### Login attempts

Flyway V9 creates the PostgreSQL table `login_attempts`. It stores temporary authentication state across restarts and backend instances. It has no user or organization foreign key. A pair must behave identically for an existing, unknown, disabled or deleted account and for a disabled organization. No user row is modified. See the [login contract](api-contract.md#login-rate-limit).

| Column | PostgreSQL type | Purpose and constraints |
| --- | --- | --- |
| `attempt_key` | `BYTEA` | Primary key, 32-byte HMAC-SHA-256 digest of the normalized email and canonical client IP. |
| `failed_attempts` | `SMALLINT` | Required, 0–3. Zero allows initialization under lock. A count of 3 requires a block. Remove the row on successful login. |
| `window_started_at` | `TIMESTAMPTZ` | Null during initialization at count 0. A finite timestamp is required from the first failure, which starts the fixed window. |
| `blocked_until` | `TIMESTAMPTZ` | Null unless the count is 3. When present, must be finite and later than the window start. The service sets it to 15 minutes after the third failure. |

The backend trims the email and uses PostgreSQL `lower()` as in the login lookup. HMAC-SHA-256 covers the four-byte big-endian length of the UTF-8 email, the email bytes and the binary IP address. All instances use the same dedicated `LOGIN_RATE_LIMIT_SECRET`. See the [client address and shared secret rules](../README.md#begränsning-av-inloggningsförsök). The table stores no raw addresses, passwords or secrets. Treat the digest as pseudonymous data.

A separate transaction initializes a missing row with `INSERT ... ON CONFLICT DO NOTHING`, locks it with `SELECT ... FOR UPDATE` and checks the time after acquiring the lock. Failed authentications commit before returning 401 or 429. Validation and server errors do not increment the count. If the check or commit fails, login returns 503 without granting access. BCrypt runs under the lock. Concurrent requests waiting on that lock also occupy database connections and can exhaust the shared pool.

An active block takes precedence over the original window and never extends. Reset on successful authentication before a block. On access, discard expired state even if cleanup has not run. An unblocked row expires 15 minutes after the first failure. A blocked row expires only at `blocked_until`.

Each instance schedules cleanup with a five-minute initial delay and a five-minute delay after each run. Each run deletes at most 1,000 expired rows using `FOR UPDATE SKIP LOCKED` and rechecks expiry before deletion. Partial indexes on `window_started_at` and `blocked_until` support the two expiry conditions. Monitor growth and cleanup lag. Many distinct pairs can exhaust storage faster than cleanup can reclaim it. The per-pair limit does not stop distributed attempts from different IP addresses. Apply broader traffic limits before public exposure.

## Relationships and ER diagram

Each organization has zero or more users, reports, measurement requests, and notifications. Every report has one reporting user. A request has one requester, zero or one assignee, and zero or one source and result report. Each notification has one recipient and optionally one request. Completion must create a new result report; historical and source reports cannot be reused. No unique result-report constraint has been approved. The physical foreign keys permit multiple request references to a report; transactional service enforcement must uphold the new-report-per-completion rule. The diagram describes physical cardinality, not permission to reuse a historical result.

The diagram shows relationship-bearing fields; the tables above are the complete column specifications. Organization consistency is stronger than the individual relationships shown here.

```mermaid
erDiagram
    organizations ||--o{ users : contains
    organizations ||--o{ reports : owns
    organizations ||--o{ measurement_requests : owns
    organizations ||--o{ notifications : owns
    users ||--o{ reports : creates
    users ||--o{ measurement_requests : requests
    users o|--o{ measurement_requests : assigned_to
    reports o|--o{ measurement_requests : source
    reports o|--o{ measurement_requests : result
    users ||--o{ notifications : receives
    measurement_requests o|--o{ notifications : concerns

    organizations {
        bigint id PK
    }
    users {
        bigint id PK
        bigint organization_id FK
        varchar avatar_key
        timestamptz avatar_updated_at
    }
    reports {
        bigint id PK
        bigint organization_id FK
        bigint user_id FK
    }
    measurement_requests {
        bigint id PK
        bigint organization_id FK
        bigint requested_by FK
        bigint assigned_to FK
        bigint source_report_id FK
        bigint result_report_id FK
    }
    notifications {
        bigint id PK
        bigint organization_id FK
        bigint user_id FK
        bigint measurement_request_id FK
    }
```

## Role hierarchy and access rules

`ADMIN` inherits `AGENT`, which inherits `USER`. These are application authorization rules; storing a role string and checking its allowed values does not enforce permissions.

| Action | USER | AGENT | ADMIN |
| --- | --- | --- | --- |
| Create, view, edit own reports and confirm own classification | Yes | Yes | Yes |
| View others' reports within the organization | No | Yes | Yes |
| Edit others' reports within the organization | No | No | Yes |
| Soft-delete reports within the organization | No | No | Yes |
| Perform requested measurements and receive own notifications | Yes | Yes | Yes |
| Request measurements, send notifications, use AI agent, coordinate snow removal | No | Yes | Yes |
| Manage municipal accounts and roles | No | No | Yes |
| Soft-delete another account in the same organization | No | No | Yes |

Authentication is required. Derive the acting user and organization from the authenticated server-side identity, never from client-provided IDs. Scope every read and write, including asynchronous work and image access, to the authorized organization. Ownership checks additionally restrict USER report access. Notification reads and read-state updates must target their recipient. All listed permissions require both an enabled user and an enabled organization. Disabled users, including users in disabled organizations, must not authenticate or continue authorized operations; login-time checks alone are insufficient. They cannot receive new measurement assignments or broadcast notifications. Preserve existing reports, requests, and notifications. Handling already assigned requests after disabling remains open; do not assume automatic cancellation or reassignment. Request-list visibility, cancellation, reassignment, and administrator confirmation on behalf of another reporter remain service-policy questions.

## Database constraints and integrity

### Column and value constraints

The Flyway migrations define the exact constraint names and SQL.

- Enforce required fields using `NOT NULL`, primary keys for the original five tables using identity `BIGINT`, and stated string lengths using `VARCHAR(n)`.
- In both reports and measurement requests, enforce latitude between -90 and 90 inclusive and longitude between -180 and 180 inclusive. Reject non-finite numeric inputs at validation and persistence boundaries; ensure PostgreSQL checks exclude NaN and infinities.
- Enforce finite, non-negative `snow_depth_cm`. `NUMERIC(6,2)` accommodates at most 9999.99; this is a storage limit, not a confirmed operational plausibility threshold. Precision/rounding policy for extra decimal places remains open.
- `ck_users_avatar` (V7) allows either two nulls or two non-null values. A non-null `avatar_key` must contain at least one non-whitespace character (`avatar_key ~ '[^[:space:]]'`). The constraint cannot verify that the stored object exists.
- Enforce a nonempty report image reference, for example `length(btrim(image_key)) > 0`, in addition to `NOT NULL`. Existence, valid image content, access control, and storage lifecycle require application/storage validation.
- Use a unique expression index on `lower(email)` to enforce case-insensitive global uniqueness without introducing a `citext` extension. Align lookup and normalization with that rule. A separate ordinary unique index on `email` is unnecessary.
- Add `CHECK` constraints for all listed role, classification, AI status, assignment type, and request status values. Nullable classification columns may remain null. Application enums alone are insufficient database validation.
- Enforce `version >= 0`; increments happen on all report mutations, including AI updates and soft deletion.

### Organization consistency and composite foreign keys

To enforce mandatory isolation, retain the specified direct organization foreign keys and use the following composite keys to prevent cross-organization relationships:

| Referencing columns | Referenced columns |
| --- | --- |
| reports (organization_id, user_id) | users (organization_id, id) |
| measurement_requests (organization_id, requested_by) | users (organization_id, id) |
| measurement_requests (organization_id, assigned_to) | users (organization_id, id) |
| measurement_requests (organization_id, source_report_id) | reports (organization_id, id) |
| measurement_requests (organization_id, result_report_id) | reports (organization_id, id) |
| notifications (organization_id, user_id) | users (organization_id, id) |
| notifications (organization_id, measurement_request_id) | measurement_requests (organization_id, id) |

Create `UNIQUE (organization_id, id)` constraints on users, reports, and measurement_requests as composite foreign-key targets. They support tenant consistency despite the globally unique primary IDs. These composite foreign keys replace redundant single-column foreign keys for the same relationship. Use normal nullable composite-key semantics (`MATCH SIMPLE`) for optional assignees, reports, and notification request references; a null reference is allowed while `organization_id` stays required.

`notifications.organization_id` is required and directly references organizations.id. The two notification composite foreign keys above enforce recipient/request organization equality. Use composite foreign keys, not database triggers. All four organization-owned child tables have a direct organization foreign key.

Foreign keys prevent inconsistent relationships, not unauthorized reads. Organization-scoped repository operations remain mandatory. PostgreSQL row-level security is an optional additional defense, not an approved MVP requirement. Account transfers between organizations are unspecified and can invalidate historical ownership; **recommendation:** treat organization membership as immutable pending an explicit transfer policy.

### Foreign-key deletion policies and soft deletion

Use restrictive foreign-key deletion policies (`ON DELETE RESTRICT`) and no cascading key updates to preserve historical relationships. Keep organization/user records when disabled. Do not cascade-delete reports, requests, or notifications. Nullable references do not imply `ON DELETE SET NULL`; preserve source and result links when reports are soft-deleted.

Only ADMIN within the organization may delete a report, by setting `deleted_at` with optimistic locking. Exclude deleted reports (`deleted_at IS NULL`) from normal report queries, maps, geographic filtering, and AI agent data. Async AI result writes must also reject deleted reports. Historical request references remain intact; their UI representation is a service/UI detail and must not expose deleted reports through normal data queries.

Permanent deletion and automated retention are outside the MVP scope and do not block these migrations. Image storage cleanup details must respect retained report references.

### Human confirmation and AI consistency

Enforce `surface_type` and `confirmed_at` as either both null or both non-null. Persist classification and confirmation timestamp atomically. `UNKNOWN` is a valid explicit classification. Users may confirm regardless of AI status; AI failure or quota limitations must not block saving, classification, or confirmation. AI writes must never change human-confirmed `surface_type` or `confirmed_at`.

The confirmation timestamp does not identify an actor. Whether an ADMIN may confirm on behalf of another reporter remains a service authorization question; no confirmer column or audit table is introduced.

When replacing a report image, atomically clear `ai_surface_type`, `ai_analysis`, `ai_model`, and `ai_analyzed_at`; reset `ai_status` to PENDING; clear `surface_type` and `confirmed_at`; and advance the report version. This invalidates outstanding analysis of the previous image. Other AI input edits must also invalidate outdated AI output. Coordinate the exact additional AI inputs with the AI developer. Do not automatically clear human confirmation for unrelated edits; reconfirmation policy for additional AI inputs can be resolved during service development.

The approved `ck_reports_ai_completion` constraint requires both `ai_surface_type` and `ai_analyzed_at` to be non-null when `ai_status = COMPLETED`. PENDING, PROCESSING, and FAILED impose no additional nullability requirements through this check, so reports can still be saved and manually classified regardless of AI status. Human classification and confirmation remain independent. Mandatory analysis text or model name is not approved; remaining payload and failure-presentation details belong to AI service development. No error, retry, job-token, or input-revision columns are introduced.

### Optimistic locking, asynchronous writes, and recovery

Map `reports.version` with JPA `@Version`, retaining `DEFAULT 0`. Every report mutation, including image changes, confirmation, AI updates, and soft deletion, must respect optimistic locking. Native/bulk updates must explicitly compare and advance the version because they can bypass JPA entity locking. Update `updated_at` on each mutation.

An asynchronous AI result may be persisted only if report ID, organization, expected report version, PROCESSING status, and non-deleted state still match. A safe implementation moves PENDING to PROCESSING with a version increment and carries that resulting version with the job. A conditional result update advances the version again; zero affected rows means rejection. Never reload a new report version and apply an old AI result to it.

Rejected results and worker failures must not leave reports permanently stuck in PROCESSING. Implement recovery using the existing status, version, and timestamps, without extra fields or tables. Required behavior is to discard stale output, inspect current state, and safely requeue fresh analysis or mark an attempt FAILED so manual reporting remains available. Recovery transitions must use expected-state/version checks and must not overwrite newer work or revive deleted reports. Never reuse the rejected payload for a retry.

During service development, define retry limits/backoff, failure handling, worker restart recovery, and a bounded stale-PROCESSING detection/reconciliation mechanism. A recovery sweep using existing `updated_at` is an implementation option, not a dedicated processing-start timestamp: unrelated edits also update it. Account for that limitation and reconcile version conflicts explicitly. A retry analyzes current input with a new expected version. The single version may reject otherwise valid AI work after an unrelated edit; this is acceptable only with reliable recovery. These service details are required before AI deployment, not before schema creation.

### Assignment, status, and completion consistency

Enforce `assignment_type = INDIVIDUAL` implies `assigned_to IS NOT NULL`. A broadcast is unassigned while awaiting its first claim and has an assignee afterwards; do not constrain every BROADCAST row to a null assignee. All active USER, AGENT, and ADMIN accounts within the same active organization are eligible recipients and claimants. Disabled accounts and accounts from other organizations are ineligible.

A broadcast claim must atomically set the authenticated claimant as `assigned_to` and transition PENDING to IN_PROGRESS. Implement this with a conditional update scoped by organization, BROADCAST, PENDING, and null assignee, or an equivalent locked transaction. Exactly one concurrent attempt may succeed. Check user/organization activation in the transaction and coordinate with concurrent disabling so new assignments cannot bypass eligibility. After success, other recipients must be denied even if their notification or screen is stale.

For a historical individual request, acceptance is restricted to its assigned user and transitions PENDING to IN_PROGRESS using equivalent concurrency checks. Read notification state is independent of request acceptance. Requests have no version column; use expected-state updates or row locks for transitions.

Enforce that COMPLETED requests have an assignee, `result_report_id`, and `completed_at`. The approved `ck_measurement_requests_completion` requires both completion fields to be null for every other status, including CANCELLED. Completed requests are not reopened while retaining completion fields in the MVP. Also enforce that a non-null result is different from a non-null source report. Completion must create a new report by the assigned user within the same organization and persist the report and request completion in one database transaction. A historical report, including the source report, cannot be reused. Roll back both writes if completion loses a concurrency race. Composite foreign keys enforce the organization relationship, but author equality and creation within the completion transaction require service enforcement. Soft deletion of either referenced report preserves the historical link.

| Status | Agreed semantics |
| --- | --- |
| PENDING | Awaiting acceptance; individual requests have an assignee, unclaimed broadcasts do not; both completion fields are null |
| IN_PROGRESS | Accepted by the assignee; a broadcast claim assigns exactly one user; both completion fields are null |
| COMPLETED | New result report persisted by the assignee, with result_report_id and completed_at required |
| CANCELLED | Both completion fields are null; cancellation authority and permitted transitions remain service-policy questions |

Add checks requiring an assignee for IN_PROGRESS and COMPLETED, and no assignee for a PENDING broadcast. Completion fields must be present together for COMPLETED and absent together for all other statuses; partial completion data is invalid in every status. This row invariant does not authorize or implement transitions. Cancellation/reopening permissions and handling already assigned requests after disabling remain service-policy questions, subject to the approved prohibition on retaining completion fields outside COMPLETED. These questions do not block the agreed table definitions or checks.

## Index strategy

Use the following minimal practical B-tree index set. Primary keys and unique constraints already create supporting unique indexes; do not duplicate them. PostgreSQL foreign keys do not automatically index referencing columns. Full relationship indexes are retained where active-row partial indexes would omit historical rows.

| Table | Index / predicate | Purpose |
| --- | --- | --- |
| users | Unique lower(email) | Global case-insensitive email uniqueness and login lookup |
| users | Unique (organization_id, id) | Composite FK target and organization-scoped user listing |
| reports | Unique (organization_id, id) | Composite FK target and organization-scoped lookup |
| reports | (organization_id, created_at DESC, id DESC) WHERE deleted_at IS NULL | Active organization report feed with stable timestamp ordering |
| reports | (organization_id, user_id, created_at DESC, id DESC) | Own-report queries and referencing-user FK checks, including historical rows |
| reports | (organization_id, surface_type, created_at DESC) WHERE deleted_at IS NULL | Active reports filtered by human-confirmed classification |
| reports | (organization_id, latitude, longitude) WHERE deleted_at IS NULL | Initial geographic bounding-box filtering |
| measurement_requests | Unique (organization_id, id) | Required composite target for notification request FK |
| measurement_requests | (organization_id, status, created_at DESC, id DESC) | Organization queues, including pending broadcasts |
| measurement_requests | (organization_id, assigned_to, status, created_at DESC) | Assigned-user queues and assignee FK checks |
| measurement_requests | (organization_id, requested_by) | Requester lookup and requester FK checks |
| measurement_requests | (organization_id, source_report_id) WHERE source_report_id IS NOT NULL | Source relationship lookup and FK checks |
| measurement_requests | (organization_id, result_report_id) WHERE result_report_id IS NOT NULL | Result relationship lookup and FK checks |
| notifications | (organization_id, user_id, created_at DESC, id DESC) | Recipient inbox, unread filtering, and composite recipient FK checks |
| notifications | (organization_id, measurement_request_id) WHERE measurement_request_id IS NOT NULL | Request notification lookup and composite request FK checks |

The organization-leading indexes also support the direct organization foreign keys. Do not add standalone organization, user, timestamp, or status indexes where the listed leading columns cover the query. Own-report queries must explicitly exclude deleted reports even though their index includes historical rows. Unread inbox queries filter `read_at IS NULL` using the regular inbox index; defer a dedicated unread-notification partial index until actual workload justifies it.

A latitude/longitude B-tree is not a two-dimensional spatial index: after an inequality on latitude, longitude may mainly filter candidates. Geographic queries include organization and non-deleted filters; antimeridian-crossing boxes require split longitude ranges. Defer additional geographic indexes until representative query plans justify them. No PostGIS, AI-classification index, global timestamp index, or request-map index is introduced without a demonstrated requirement.

## Ordered Flyway migrations

These files are present in `backend/src/main/resources/db/migration/`. Verify the deployed Flyway history separately. Never modify an applied migration.

| Order | Filename | Contents |
| --- | --- | --- |
| 1 | V1__create_organizations.sql | Organization table, identity PK, required fields, enabled default, created_at/updated_at defaults |
| 2 | V2__create_users.sql | User table, organization FK, role check, composite unique key, unique lower(email) index, enabled and timestamp defaults |
| 3 | V3__create_reports.sql | Report table, organization/composite author FKs, composite unique key, coordinate/depth/image and enum checks, paired human classification/confirmation check, ck_reports_ai_completion, deleted_at, version default 0/non-negative check, timestamp defaults |
| 4 | V4__create_measurement_requests.sql | Request table, organization/composite user/report FKs, UNIQUE (organization_id, id), coordinate/enum/assignment checks, ck_measurement_requests_completion requiring both completion fields for COMPLETED and neither otherwise, distinct source/result check, timestamp defaults |
| 5 | V5__create_notifications.sql | Notification table with required organization_id FK, composite recipient and optional request FKs, created_at default; no isolation triggers |
| 6 | V6__add_query_indexes.sql | Non-unique query and referencing-FK indexes listed above; no duplicates of PK/unique indexes, no dedicated unread or additional geographic indexes |
| 7 | V7__add_user_avatar.sql | Nullable users.avatar_key and users.avatar_updated_at with the ck_users_avatar check |
| 8 | V8__add_user_soft_delete.sql | Nullable `users.deleted_at` (TIMESTAMPTZ). The `ck_users_deleted_disabled` check prevents deleted accounts from being active. |
| 9 | V9__create_login_attempts.sql | Login counters keyed by a 32-byte digest, count and timestamp checks, and two partial indexes for cleanup. |
| 10 | V10__add_report_edited_at.sql | Nullable `reports.edited_at` (TIMESTAMPTZ), without a default or backfill. |
| 11 | V11__create_auth_sessions.sql | Session deadlines, revocation, spent refresh digests and cleanup indexes. |

Use TIMESTAMPTZ and DEFAULT CURRENT_TIMESTAMP for required creation/update timestamps throughout V1-V5. Include restrictive FK deletion policies with table creation. V7 adds no timestamp trigger or separate image table. Keep integrity constraints with their tables so tenant isolation is present immediately. Do not put initial administrator credentials in migrations; manual provisioning is a separate operational process.

Future implementation verification should apply the migration chain to an empty PostgreSQL database and test upgrades against representative prior states, then verify Hibernate validation. Test enum values, nullability/defaults, coordinate/depth limits including non-finite inputs, case-insensitive email collisions, cross-organization references including notifications, confirmation/completion checks, and restrictive deletion. Service tests must cover disabled identities, report filtering, concurrent claims, transactional completion with a fresh assignee-owned report, image reconfirmation, rejected stale AI writes, and recovery after worker failures. These are future implementation checks, not tests executed for this documentation update.

## Confirmed requirements

- PostgreSQL; Flyway-only schema management; Hibernate validation; English plural table names, snake_case columns, BIGINT identity PKs for the original five tables, TIMESTAMPTZ timestamps, image references, and no PostGIS.
- Eight tables as specified, including required notifications.organization_id and its composite foreign keys; fixed field types, nullability, explicit defaults, and allowed value lists.
- One organization per user, mandatory organization isolation, administrator-created accounts, manual initial administrator provisioning, and hierarchical roles.
- One image, manually measured snow depth, and valid GPS coordinates per report. Human and AI classifications stay separate; reporting and manual confirmation work regardless of AI status or quota failures. Completed AI analysis requires ai_surface_type and ai_analyzed_at.
- Own-report access for all roles; organization-wide reading for AGENT/ADMIN; editing others' reports and soft deletion reserved for ADMIN. New measurements create new reports.
- AI input edits invalidate outdated output; stale asynchronous results cannot overwrite newer data or human classifications. Image replacement clears both AI output and human confirmation.
- New broadcast pool requests within an active organization, active claimants of all three roles, atomic single-user claiming, and assignee-only acceptance for historical individual requests.
- Completion creates a new report by the assignee in the same organization and transaction; completed requests require a result report and completion timestamp; all other statuses require both fields to be null.
- Individual notifications and independent read state, with no new assignments or broadcast notifications for disabled users or organizations. Disabled identities cannot authenticate or continue authorized operations; history remains intact.
- Manual snow-removal contact; no full work order management, required external push service, permanent deletion, or automated retention in the MVP.

## Approved technical decisions

1. **Soft deletion:** retain reports.deleted_at; ADMIN-only deletion within the organization; exclude deleted reports from normal queries, maps, geographic filters, and AI agent data while preserving request relationships.
2. **Optimistic locking:** retain version with default 0 and use JPA @Version. All mutations respect it; asynchronous results require matching organization, expected version, PROCESSING status, and non-deleted state. Discard stale payloads and recover failed/rejected work without permanent PROCESSING states or new schema fields.
3. **Notification isolation:** required organization_id, direct organization FK, composite recipient/request FKs, and the measurement_requests composite unique target; no database-trigger alternative.
4. **Broadcast recipients:** when NotificationService is available, all active USER, AGENT, and ADMIN accounts in the same active organization receive individual notifications with independent read status.
5. **Atomic acceptance:** one eligible broadcast claimant atomically assigns themselves and moves PENDING to IN_PROGRESS; only the assigned user may accept an individual request.
6. **Completion:** persist a new assignee-owned report and request completion in one transaction. Historical/source reports cannot be reused. Keep result/source relationships after soft deletion.
7. **Manual classification:** permit classification and confirmation in every AI status, including UNKNOWN; persist classification and confirmation together, and never let AI overwrite them.
8. **Image replacement:** clear all four AI output fields and both human confirmation fields, reset AI status to PENDING, and invalidate outstanding work. Invalidate AI output for other AI input edits; do not clear human confirmation for unrelated edits.
9. **Disabled identities:** block authentication and ongoing authorized operations, new measurement assignments, and broadcast notifications; preserve history with no cascade deletion. Handling existing assignments remains a service-policy question.
10. **Indexes and timestamps:** use the minimal index set, defer unread and extra geographic indexes, use DEFAULT CURRENT_TIMESTAMP for required created_at/updated_at, application-managed subsequent updated_at, and Java Instant; no timestamp triggers or PostGIS.

### Subsequently approved integrity rules

- **AI completion:** `ck_reports_ai_completion` requires ai_surface_type and ai_analyzed_at for COMPLETED only. Other AI statuses and manual human classification remain supported.
- **Request completion:** `ck_measurement_requests_completion` requires both result_report_id and completed_at for COMPLETED, and both null otherwise. Completed requests are not reopened while retaining completion fields in the MVP.

## Remaining questions and architectural risks

### Migration prerequisites and blockers

The repository includes V1 through V11. Confirm the applied versions for each deployment using Flyway history. Notification isolation, timestamp ownership/defaults, soft deletion, versioning, and required completion data are resolved. No inconsistency was identified among the ten approved decisions and the two subsequent integrity rules.

Check Flyway history and coordinate any new version with the other developers before adding a migration.

The schema intentionally relies on service transactions for authorization, active-account eligibility, fresh-result creation, result-author equality, and concurrency. Composite FKs alone do not enforce these behaviors; this is an enforcement boundary, not a conflict between approved decisions.

### Service-development questions (do not block the agreed migrations)

| Topic | Remaining question / risk | Required follow-up |
| --- | --- | --- |
| Disabled users/organizations | Already assigned requests need handling; histories must remain | Agree whether/how existing assignments are cancelled or reassigned; do not invent automatic transitions |
| Request lifecycle | Cancellation authority, reassignment, reopening, and request-list visibility are incomplete | Resolve before implementing those operations; preserve approved acceptance, new-report completion, and completion-field nullability rules |
| AI recovery | Worker crashes and version conflicts can strand PROCESSING work; updated_at is not a job-start timestamp | Define recovery bounds, retries/backoff, restart reconciliation, and conditional transitions using existing fields before AI deployment |
| Additional AI inputs | Inputs besides the image and their human reconfirmation effects are not listed | Coordinate with the AI developer; always invalidate obsolete AI output, preserve confirmation for unrelated edits |
| AI payload contract | Completed AI requires classification and analysis timestamp; analysis text/model requirements and failure presentation remain unspecified | Define the remaining service contract without weakening ck_reports_ai_completion or adding unapproved fields |
| Human confirmation | ADMIN edits do not define authority to confirm for another user; no actor/audit history is stored | Define confirmation permissions; no extra audit fields or tables are part of this MVP specification |
| Broadcast delivery | Eligible population is approved, but concurrent disabling and notification retry mechanics need implementation | Recheck eligibility transactionally; ensure individual notifications and avoid duplicate delivery on retries without introducing unapproved schema |
| Authentication | Existing sessions must stop granting operations after user or organization disabling | Recheck user, organization and live session on protected requests and refresh. User deactivation or soft deletion revokes all sessions, preserving business history. |
| Membership transfers | Changing organization could conflict with historical ownership and FKs | Do not assume a transfer feature; resolve any requested transfer policy separately |
| Image storage | A key cannot ensure file existence or coordinate storage and database writes | Define authorized access, upload/replacement failure cleanup, and historical-reference handling |
| Validation | Whitespace normalization, depth rounding, and any practical depth limits remain service details | Align validation with fixed DB ranges/types and global case-insensitive email uniqueness; do not invent extra domain limits |
| Historical precision | created_at is persistence time; edits replace previous values in a report | Document this MVP limitation; observation timestamps and correction audit trails are not approved additions |
| Deleted-report presentation | Requests retain links to reports excluded from normal queries | Define historical-link presentation without leaking deleted reports into normal views or AI data |
| Performance | Bounding-box B-trees have limits; extra indexes impose write costs | Measure representative queries before adding unread or extra geographic indexes |

Permanent deletion and automated retention are outside scope, not pending MVP migration decisions. No schema migrations, dependencies, application/configuration changes, or live database operations are part of this documentation task.

## Authentication sessions

Implemented by `V11__create_auth_sessions.sql`. See the [session contract](api-contract.md#browser-sessions).

| Table | Columns and constraints |
| --- | --- |
| auth_sessions | id UUID primary key, user_id BIGINT FK to users(id), refresh_token_hash BYTEA unique (32 bytes), created_at and expires_at TIMESTAMPTZ, nullable last_refreshed_at and revoked_at TIMESTAMPTZ |
| used_refresh_tokens | token_hash BYTEA primary key (32 bytes), session_id UUID FK to auth_sessions(id) ON DELETE CASCADE, used_at TIMESTAMPTZ |

All columns are required unless marked nullable. Index auth_sessions(user_id), auth_sessions(expires_at) and used_refresh_tokens(session_id). Use a fresh opaque token with at least 32 bytes from SecureRandom for login and every rotation. Store only SHA-256 digests. Keep spent hashes through session expiry to identify replay across multiple rotations. Never cascade session deletion to users or business history.

PostgreSQL is the sole session clock across instances. Sample `clock_timestamp()` after acquiring locks, including after any wait, for creation, expiry checks, rotation, revocation and cleanup. Transaction start time may be stale. Require finite immutable timestamps for creation and expiry with `expires_at = created_at + interval '120 hours'` regardless of daylight saving. Reject at or after expiry even before cleanup. Derive JWT deadlines and cookie lifetime from the same database time. The existing login attempt clock and windows are independent.

### Transaction and lock order

- Acquire only the locks needed, in order. Login takes its rate-limit row first. Administrative changes take ActiveAdminGuard first. These paths must never nest the two guards. Next lock organization, then user (administrative actor before target as today), then session rows ordered by UUID, then spent hashes. Never acquire an earlier lock from a later stage. Preserve avatar and password lock ordering. A preliminary lookup may identify keys without locks. Re-read state under lock, including credentials if changed during BCrypt verification, membership, activation, deletion, session owner and current digest.
- Create the session and reset the login counter in the existing successful authentication transaction. Keep failed password attempts independent of session failures. Serialize refresh, logout and account changes on the user and session. On rotation move the old digest into history and replace it atomically. On replay commit revocation of that session before mapping the outcome to 401 outside the transaction. Never throw an authentication exception that rolls back revocation.
- Revoke other sessions atomically with password change, checking the caller's live session under lock. Revoke all with disable or soft delete. Never restore revoked sessions on reactivation.
- Release success responses and cookies only after confirmed commit. Confirmed rollback leaves the prior state intact. Lost commit acknowledgement means the write may have persisted. Return 503 without credentials in either failure case, never infer rollback or blindly repeat rotation. Use the recovery rules in the API contract.
- Scheduled cleanup every 15 minutes in batches of at most 1,000 expired sessions using FOR UPDATE SKIP LOCKED, rechecking database time before deletion. Take no upstream locks. Cascade only to spent hashes. Monitor history growth and cleanup lag.
