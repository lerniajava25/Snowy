import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { hasRole, useCurrentUserRole } from '../auth/roles'
import { getCurrentUser, subscribeToSession } from '../auth/session'
import { CameraIcon, CommentIcon, PencilIcon, RoadIcon, RulerIcon, WarningIcon } from '../components/icons'
import LocationMap from '../components/report/LocationMap'
import ReplaceImageForm from '../components/report/ReplaceImageForm'
import ReportEditForm from '../components/report/ReportEditForm'
import ReportHeading from '../components/report/ReportHeading'
import { StaticSummaryRow } from '../components/report/SummaryRow'
import { confirmedSurfaceLabel, splitDescription } from '../components/report/types'
import Button from '../components/ui/Button'
import ConfirmDialog from '../components/ui/ConfirmDialog'
import ErrorBanner from '../components/ui/ErrorBanner'
import Notice from '../components/ui/Notice'
import PageHeader from '../components/ui/PageHeader'
import { useFocusTitle } from '../hooks/useFocusTitle'
import { useGoBack } from '../hooks/useGoBack'
import { useReportImage } from '../hooks/useReportImage'
import { ApiError } from '../services/api'
import { getErrorMessage } from '../services/errorMessages'
import { deleteReport, getReport } from '../services/reports'
import type { Id, ReportResponse } from '../types/api'
import { surfaceChoiceLabels } from '../types/labels'
import { formatEditedAt, formatSnowDepth } from '../utils/format'
import { parseId } from '../utils/id'
import type { BoardLocationState } from './RequestsPage'
// The card, fields and map are shared with the report flow.
import './NewReportPage.css'
import './ReportPage.css'

type Message = { title?: string; text: string; canRetry?: boolean }

function surfaceText(report: ReportResponse): string {
    const { other } = splitDescription(report)
    if (!other) return confirmedSurfaceLabel(report) ?? 'Väglag ej bekräftat'
    // The "Annat" text stays when the image is replaced, but the surface has to be confirmed again.
    const label = `${surfaceChoiceLabels.UNKNOWN}: ${other}`
    return report.surfaceType === null ? `${label} (ej bekräftat)` : label
}

// /rapporter/:id for everyone who may read the report; the backend decides that, and every change as well.
function ReportPage() {
    const { id: idText } = useParams()
    const id = parseId(idText)
    // Keyed, so another report never starts with this one's data or unsaved changes.
    return <ReportDetail key={id} id={id} />
}

function ReportDetail({ id }: { id: Id | null }) {
    const me = useSyncExternalStore(subscribeToSession, getCurrentUser)
    const role = useCurrentUserRole()
    const navigate = useNavigate()
    const titleRef = useFocusTitle()
    const goBack = useGoBack('/forfragningar?status=klara')

    const [run, setRun] = useState(0)
    const [loadedRun, setLoadedRun] = useState<number | null>(null)
    const [loadError, setLoadError] = useState<string | null>(null)
    const [report, setReport] = useState<ReportResponse | null>(null)
    // Missing, deleted, or not visible to this user: the server never says which.
    const [unavailable, setUnavailable] = useState(id === null)

    const [editing, setEditing] = useState(false)
    const [replacingImage, setReplacingImage] = useState(false)
    const [notice, setNotice] = useState<string | null>(null)
    const [message, setMessage] = useState<Message | null>(null)
    const [confirmingDelete, setConfirmingDelete] = useState(false)
    const [deleting, setDeleting] = useState(false)

    const image = useReportImage(report?.id ?? null)
    const messageRef = useRef<HTMLDivElement>(null)
    const editRef = useRef<HTMLButtonElement>(null)
    const replaceImageRef = useRef<HTMLButtonElement>(null)
    const deleteRef = useRef<HTMLButtonElement>(null)
    const mountedRef = useRef(false)

    useEffect(() => {
        mountedRef.current = true
        return () => {
            mountedRef.current = false
        }
    }, [])

    useEffect(() => {
        if (id === null) return
        const controller = new AbortController()
        getReport(id, controller.signal)
            .then((loaded) => {
                if (controller.signal.aborted) return
                setReport(loaded)
                setLoadError(null)
                setLoadedRun(run)
            })
            .catch((error: unknown) => {
                if (controller.signal.aborted) return
                // 401: the session has ended and RequireAuth shows the login page.
                if (error instanceof ApiError && error.status === 401) return
                if (error instanceof ApiError && error.status === 404) setUnavailable(true)
                else setLoadError(getErrorMessage(error))
                setLoadedRun(run)
            })
        return () => controller.abort()
    }, [id, run])

    useEffect(() => {
        if (message) messageRef.current?.focus()
    }, [message])

    const loading = loadedRun !== run
    // Hiding these controls is not security: the backend enforces who may change or delete a report.
    const canEdit = report !== null && me?.id === report.userId
    const canDelete = hasRole(role, 'ADMIN')
    // AGENT on own reports, ADMIN on every report in the organization; the backend refuses anything more.
    const canReplaceImage = hasRole(role, 'ADMIN') || (canEdit && hasRole(role, 'AGENT'))
    const canRequestMeasurement = hasRole(role, 'AGENT')

    function startEditing() {
        setNotice(null)
        setMessage(null)
        setEditing(true)
        window.scrollTo({ top: 0 })
        requestAnimationFrame(() => titleRef.current?.focus())
    }

    function stopEditing() {
        setEditing(false)
        window.scrollTo({ top: 0 })
    }

    function startReplacingImage() {
        setNotice(null)
        setMessage(null)
        setReplacingImage(true)
        window.scrollTo({ top: 0 })
        requestAnimationFrame(() => titleRef.current?.focus())
    }

    function stopReplacingImage() {
        setReplacingImage(false)
        window.scrollTo({ top: 0 })
        requestAnimationFrame(() => replaceImageRef.current?.focus({ preventScroll: true }))
    }

    function showUnavailable() {
        setEditing(false)
        setReplacingImage(false)
        setUnavailable(true)
        requestAnimationFrame(() => titleRef.current?.focus())
    }

    function closeDeleteDialog() {
        setConfirmingDelete(false)
        requestAnimationFrame(() => deleteRef.current?.focus())
    }

    async function remove() {
        if (!report || deleting) return
        setDeleting(true)
        setNotice(null)
        setMessage(null)
        try {
            await deleteReport(report.id, report.version)
            // Someone who has already left the page is not pulled back to the list.
            if (!mountedRef.current) return
            const state: BoardLocationState = { notice: 'deleted' }
            navigate(`/forfragningar?${canEdit ? '' : 'visa=alla&'}status=klara`, { replace: true, state })
        } catch (error) {
            await handleDeleteError(error, report.id)
            setDeleting(false)
        }
    }

    async function handleDeleteError(error: unknown, reportId: Id) {
        const status = error instanceof ApiError ? error.status : null
        // 401: the session has ended and RequireAuth shows the login page.
        if (status === 401) return
        if (status === 404) return showUnavailable()

        const title = 'Mätningen togs inte bort'
        if (status === 409) {
            // The admin sees what changed and decides again; the delete is never repeated automatically.
            try {
                setReport(await getReport(reportId))
                setMessage({ title, text: 'Mätningen har ändrats av någon annan. Vi har laddat om den.' })
            } catch (reloadError) {
                if (reloadError instanceof ApiError && reloadError.status === 401) return
                if (reloadError instanceof ApiError && reloadError.status === 404) return showUnavailable()
                setMessage({
                    title,
                    text: 'Mätningen har ändrats av någon annan, men den kunde inte laddas om. Försök igen.',
                    canRetry: true,
                })
            }
            return
        }
        // Without an answer the report may be gone already; a new try then shows that it is.
        const uncertain = status === null
        setMessage({
            title: uncertain ? 'Vi vet inte om mätningen togs bort' : title,
            text: getErrorMessage(error) ?? 'Något gick fel. Försök igen.',
            canRetry: true,
        })
    }

    return (
        <>
            {/* "Avbryt" leaves the forms, so the back arrow cannot drop changes by mistake. */}
            <PageHeader
                title={editing ? 'Redigera mätning' : replacingImage ? 'Byt bild' : 'Mätning'}
                titleRef={titleRef}
                onBack={goBack}
                showBack={!editing && !replacingImage}
            />
            <div className="page report-page">
                {unavailable ? (
                    <div className="report-page__unavailable">
                        <p>Mätningen finns inte eller är inte tillgänglig</p>
                        <Link to="/forfragningar?status=klara" replace>
                            Till Uppdrag
                        </Link>
                    </div>
                ) : !report ? (
                    loadError ? (
                        <ErrorBanner
                            title="Mätningen kunde inte hämtas"
                            message={loadError}
                            onRetry={() => setRun((current) => current + 1)}
                            retrying={loading}
                        />
                    ) : (
                        <div className="report-page__skeleton" role="status">
                            <span className="visually-hidden">Hämtar mätningen…</span>
                            <div className="summary-card" aria-hidden="true">
                                <div className="report-heading">
                                    <span className="report-heading__photo" />
                                    <span className="report-page__skeleton-line" />
                                </div>
                                <span className="report-page__skeleton-map" />
                                <span className="report-page__skeleton-line" />
                                <span className="report-page__skeleton-line" />
                            </div>
                        </div>
                    )
                ) : editing ? (
                    <ReportEditForm
                        report={report}
                        image={image}
                        onReportChange={setReport}
                        onSaved={() => {
                            setNotice('Ändringarna är sparade.')
                            stopEditing()
                            requestAnimationFrame(() => editRef.current?.focus({ preventScroll: true }))
                        }}
                        onReloaded={(text) => {
                            setMessage({ text })
                            stopEditing()
                        }}
                        onUnavailable={showUnavailable}
                        onCancel={() => {
                            stopEditing()
                            requestAnimationFrame(() => editRef.current?.focus({ preventScroll: true }))
                        }}
                    />
                ) : replacingImage ? (
                    <ReplaceImageForm
                        report={report}
                        image={image}
                        isAuthor={canEdit}
                        onSaved={(updated) => {
                            const confirmAgain = canEdit && report.surfaceType !== null
                            setReport(updated)
                            image.retry()
                            setNotice(
                                confirmAgain
                                    ? 'Bilden är bytt. Tryck på Redigera och välj väglag igen.'
                                    : 'Bilden är bytt.',
                            )
                            stopReplacingImage()
                        }}
                        onReloaded={(latest) => {
                            setReport(latest)
                            image.retry()
                        }}
                        onUnavailable={showUnavailable}
                        onCancel={stopReplacingImage}
                    />
                ) : (
                    <>
                        {notice && <Notice>{notice}</Notice>}
                        {message && (
                            <ErrorBanner
                                ref={messageRef}
                                title={message.title}
                                message={message.text}
                                onRetry={message.canRetry ? () => void remove() : undefined}
                                retrying={deleting}
                            />
                        )}

                        <ReportCard report={report} image={image} />

                        {(canEdit || canReplaceImage || canDelete || canRequestMeasurement) && (
                            <div className="report-actions">
                                {canEdit && (
                                    <Button ref={editRef} onClick={startEditing} disabled={deleting}>
                                        <PencilIcon />
                                        Redigera
                                    </Button>
                                )}
                                {canReplaceImage && (
                                    <Button
                                        ref={replaceImageRef}
                                        variant="secondary"
                                        onClick={startReplacingImage}
                                        disabled={deleting}
                                    >
                                        <CameraIcon />
                                        Byt bild
                                    </Button>
                                )}
                                {canRequestMeasurement && (
                                    <Button
                                        variant="secondary"
                                        onClick={() => navigate(`/rapporter/${report.id}/forfragan`)}
                                        disabled={deleting}
                                    >
                                        <RulerIcon />
                                        Be om ny mätning
                                    </Button>
                                )}
                                {canDelete && (
                                    <Button
                                        ref={deleteRef}
                                        variant="danger-outline"
                                        loading={deleting}
                                        onClick={() => setConfirmingDelete(true)}
                                    >
                                        <WarningIcon />
                                        Ta bort mätning
                                    </Button>
                                )}
                            </div>
                        )}
                    </>
                )}
            </div>

            <ConfirmDialog
                open={confirmingDelete}
                title="Ta bort mätning?"
                message="Det går inte att ångra."
                confirmLabel="Ta bort"
                cancelLabel="Avbryt"
                confirmVariant="danger"
                onConfirm={() => {
                    setConfirmingDelete(false)
                    void remove()
                }}
                onCancel={closeDeleteDialog}
            />
        </>
    )
}

// Read-only, with the rows of "Kontrollera och skicka". Shows only what the reporter entered, never AI results.
function ReportCard({ report, image }: { report: ReportResponse; image: ReturnType<typeof useReportImage> }) {
    const { comment } = splitDescription(report)

    return (
        <div className="report-page__card">
            <section className="summary-card" aria-label="Mätningen">
                <ReportHeading image={image} position={report} createdAt={report.createdAt} />
                <div className="summary-card__panel">
                    <LocationMap
                        position={{ latitude: report.latitude, longitude: report.longitude }}
                        editing={false}
                        onChange={() => {}}
                    />
                </div>
                <StaticSummaryRow icon={<RoadIcon />} value={surfaceText(report)} hiddenLabel="Väglag" />
                <StaticSummaryRow
                    icon={<RulerIcon />}
                    value={formatSnowDepth(report.snowDepthCm)}
                    hiddenLabel="Snödjup"
                />
                <StaticSummaryRow
                    icon={<CommentIcon />}
                    value={comment || 'Ingen kommentar'}
                    hiddenLabel="Kommentar"
                    multiline
                />
            </section>
            {/* Only when a person corrected the report; updatedAt also changes with the AI analysis. */}
            {report.editedAt && (
                <p className="report-page__edited">
                    Redigerad <time dateTime={report.editedAt}>{formatEditedAt(report.editedAt)}</time>
                </p>
            )}
        </div>
    )
}

export default ReportPage
