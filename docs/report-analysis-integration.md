# Stage 6B: report analysis integration

This implements the approved analysis transport in `api-contract.md`. Automatic
execution is inactive: there is no production `ReportAnalysisScheduler` bean,
executor, provider implementation or recovery worker. PENDING reports remain usable.
Only tests supply scheduling doubles. Do not register a production scheduler until
execution and bounded, restart-safe recovery are implemented and verified together.

## Shared contracts and ownership

- D2 owns the HTTP endpoints, authorization, `ReportAnalysisPersistence`,
  `AnalysisWork`, `ReportAnalysisScheduler`, and the existing report repository.
- D3 owns the execution implementation and `ai.dto.AnalysisResponse` and
  `ai.ImageAnalysisResult`. These shared records are defined now; reuse them rather
  than introducing competing DTOs or another report entity/repository.
- `AnalysisResponse` always includes reportId, version, aiStatus, aiSurfaceType,
  aiAnalysis, aiModel and aiAnalyzedAt (nullable AI fields remain JSON null).
  COMPLETED requires a classification and timestamp; UNKNOWN is a classification.
  FAILED is a normal 200 read. There are no persisted job IDs or error messages.
- Results contain a required D2 SurfaceType and optional text/model (model maximum
  100 code points). D2 generates timestamps. Results never change human values.

## Execution handoff

`schedule(reportId, organizationId, pendingVersion)` is invoked only after confirmed
commit of creation, image replacement or accepted retry. Arguments are captured
from the authorized report, not request organization/user fields. Return promptly;
D3 must run provider calls asynchronously outside database transactions. A runtime
dispatch exception is logged without payload and cannot turn a committed success
into a failed HTTP response. No callback runs on rollback or uncertain commit.
The returned HTTP representation is the PENDING snapshot, even if a future worker
has already advanced the database by the time the client polls.

D3 calls `claim(reportId, organizationId, pendingVersion)`. Exactly one matching
PENDING version can become PROCESSING. An empty Optional means no work was claimed.
The returned AnalysisWork contains the processing version and image key. All
persistence methods use short independent transactions, including when invoked
from an after-commit callback. No provider call belongs inside those transactions.

Call `complete(work, result)` or `fail(work)` with the original token. Both return
false on stale version, wrong organization/state, missing or deleted report. They
must not be retried with a newly loaded version and the old output. Completion and
failure advance version/updatedAt; completion sets aiAnalyzedAt; failure clears AI
output. All transitions preserve human confirmation. The internal persistence API
is for trusted server work, not an externally callable authorization API. D3/D4 must
settle active organization/user checks and deactivation races before enabling work.

## Image lifetime and input dependencies

Only the image is an analysis input in this stage. AnalysisWork captures its key,
not bytes and not a storage lease. Replacement deletes the previous image after
commit. D3 must obtain and own a bounded private snapshot before provider execution,
close storage streams, and handle missing/deleted objects as a failed or superseded
attempt. Merely opening a stream does not guarantee lifetime across storage providers.
Never reopen a newer image under an old work token or leak internal keys publicly.
Image replacement clears both AI output and human confirmation and schedules the
new PENDING version. Metadata edits preserve existing output/confirmation, but their
shared version increment can invalidate an in-flight attempt.

Before adding description, coordinates, depth, weather or any other input, enumerate
dependencies with D2, extend the snapshot, and invalidate AI fields on actual input
changes. Agree human reconfirmation rules explicitly; unrelated edits must not clear
confirmation. Manual snow depth is never replaced by AI estimation.

## Required D3 recovery before activation

Recovery must cover absent/failed dispatch, executor rejection, timeouts, quota,
process restart, interrupted PROCESSING and rejected stale results. A confirmation
or metadata correction can strand PROCESSING even though the image is unchanged.
Discard the old payload, inspect current state and conditionally requeue fresh input
or mark failed without overwriting a newer attempt or reviving a deleted report.
The current fail method deliberately cannot fail a newer version using an old token.
Coordinate additional conditional recovery operations with D2; they are not included
in Stage 6B. Do not bypass the boundary with unconditional repository writes.

Agree timeout, bounded retries/backoff, stale grace, restart reconciliation and
in-memory attempt coordination. updatedAt is not a dedicated processing-start time
and changes during unrelated edits. Use existing state/version/timestamps; no new
queues, tables or migrations. Recovery is an activation prerequisite, not supplied
by the HTTP retry endpoint (author or ADMIN, FAILED only, expected version required).
