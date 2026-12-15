import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { hasRole, useCurrentUserRole } from '../auth/roles'
import { getCurrentUser, subscribeToSession } from '../auth/session'
import { CheckIcon, ClipboardIcon, CommentIcon, ProfileIcon, UsersIcon, WarningIcon } from '../components/icons'
import LocationMap from '../components/report/LocationMap'
import { reportTitle } from '../components/report/reportTitle'
import { StaticSummaryRow } from '../components/report/SummaryRow'
import RequestStatusBadge from '../components/requests/RequestStatusBadge'
import Button from '../components/ui/Button'
import ConfirmDialog from '../components/ui/ConfirmDialog'
import ErrorBanner from '../components/ui/ErrorBanner'
import Notice from '../components/ui/Notice'
import PageHeader from '../components/ui/PageHeader'
import { useFocusTitle } from '../hooks/useFocusTitle'
import { useGoBack } from '../hooks/useGoBack'
import { useMeasurementRequest } from '../hooks/useMeasurementRequest'
import { ApiError } from '../services/api'
import { getErrorMessage } from '../services/errorMessages'
import {
    acceptMeasurementRequest,
    cancelMeasurementRequest,
    getMeasurementRequest,
    listAllEligibleAssignees,
} from '../services/measurementRequests'
import type { Id, MeasurementRequestResponse, RecipientResponse } from '../types/api'
import { formatDayHeading, formatTime } from '../utils/format'
import { parseId } from '../utils/id'
import './NewReportPage.css'
import './ReportPage.css'
import '../components/requests/requests.css'

// Set by CreateRequestPage after the server has confirmed the new request.
export type RequestLocationState = { notice?: 'created' } | null

type Action = 'accept' | 'cancel'
type Message = { title: string; text: string; retry?: Action }

const ACTIONS: Record<Action, { run: typeof acceptMeasurementRequest; done: string; failed: string; unknown: string }> = {
    accept: {
        run: acceptMeasurementRequest,
        done: 'Du har accepterat förfrågan. Nu kan du utföra mätningen.',
        failed: 'Förfrågan kunde inte accepteras',
        unknown: 'Vi vet inte om förfrågan accepterades',
    },
    cancel: {
        run: cancelMeasurementRequest,
        done: 'Förfrågan är avbruten.',
        failed: 'Förfrågan kunde inte avbrytas',
        unknown: 'Vi vet inte om förfrågan avbröts',
    },
}

// /forfragningar/:id for everyone who may read the request; the backend decides that, and every change as well.
function RequestPage() {
    const { id: idText } = useParams()
    const id = parseId(idText)
    return <RequestDetail key={id} id={id} />
}

function RequestDetail({ id }: { id: Id | null }) {
    const me = useSyncExternalStore(subscribeToSession, getCurrentUser)
    const role = useCurrentUserRole()
    const isCoordinator = hasRole(role, 'AGENT')
    const location = useLocation()
    const navigate = useNavigate()
    const goBack = useGoBack('/forfragningar')
    const titleRef = useFocusTitle()

    const { request, setRequest, unavailable, setUnavailable, loadError, loading, reload } = useMeasurementRequest(id)
    const people = usePeople(isCoordinator)
    const [notice, setNotice] = useState<string | null>(() =>
        (location.state as RequestLocationState)?.notice === 'created' ? 'Förfrågan är skapad.' : null,
    )
    const [message, setMessage] = useState<Message | null>(null)
    const [running, setRunning] = useState<Action | null>(null)
    const [confirmingCancel, setConfirmingCancel] = useState(false)
    const messageRef = useRef<HTMLDivElement>(null)
    const performRef = useRef<HTMLAnchorElement>(null)
    const cancelRef = useRef<HTMLButtonElement>(null)

    // The notice is shown once: coming back to this page later must not show it again.
    useEffect(() => {
        if (location.state) navigate(location.pathname, { replace: true, state: null })
    }, [location.state, location.pathname, navigate])

    useEffect(() => {
        if (message) messageRef.current?.focus()
    }, [message])

    async function run(action: Action) {
        if (!request || running) return
        setRunning(action)
        setNotice(null)
        setMessage(null)
        try {
            setRequest(await ACTIONS[action].run(request.id))
            setNotice(ACTIONS[action].done)
            // The tapped button is gone: accepting leads on to the measurement, cancelling leaves no action.
            requestAnimationFrame(() => (performRef.current ?? titleRef.current)?.focus({ preventScroll: true }))
        } catch (error) {
            await handleError(error, action, request.id)
        } finally {
            setRunning(null)
        }
    }

    async function handleError(error: unknown, action: Action, requestId: Id) {
        const status = error instanceof ApiError ? error.status : null
        // 401: the session has ended and RequireAuth shows the login page.
        if (status === 401) return
        const title = ACTIONS[action].failed
        if (status === 404) {
            setUnavailable(true)
            setMessage({ title, text: 'Förfrågan är inte längre tillgänglig för dig.' })
            return
        }
        if (status === 409) {
            // Show how the request is now. The action is never repeated automatically.
            try {
                setRequest(await getMeasurementRequest(requestId))
                setMessage({ title, text: 'Förfrågan har ändrats. Vi har laddat om den.' })
            } catch (reloadError) {
                const reloadStatus = reloadError instanceof ApiError ? reloadError.status : null
                if (reloadStatus === 401) return
                // A broadcast someone else took: the server lets a USER read it no more.
                if (reloadStatus === 404) {
                    setUnavailable(true)
                    setMessage({ title, text: 'Förfrågan har ändrats och är inte längre tillgänglig för dig.' })
                } else {
                    setMessage({ title, text: getErrorMessage(error) ?? 'Något gick fel. Försök igen.', retry: action })
                }
            }
            return
        }
        // Without an answer the change may have been saved; a new try then shows that it is.
        setMessage({
            title: status === null ? ACTIONS[action].unknown : title,
            text: getErrorMessage(error) ?? 'Något gick fel. Försök igen.',
            retry: action,
        })
    }

    // Hiding these controls is not security: the backend enforces who may do what.
    const isOpen = request?.status === 'PENDING' || request?.status === 'IN_PROGRESS'
    const isMine = request !== null && request.assignedTo === me?.id
    const canAccept = request?.status === 'PENDING' && (request.assignmentType === 'BROADCAST' || isMine)
    const canPerform = request?.status === 'IN_PROGRESS' && isMine
    const canCancel =
        isOpen && isCoordinator && (request?.requestedBy === me?.id || hasRole(role, 'ADMIN'))

    const banner = message && (
        <ErrorBanner
            ref={messageRef}
            title={message.title}
            message={message.text}
            onRetry={message.retry && (() => void run(message.retry as Action))}
            retrying={running !== null}
        />
    )

    return (
        <>
            <PageHeader title="Mätförfrågan" titleRef={titleRef} onBack={goBack} />
            <div className="page">
                {unavailable ? (
                    <>
                        {banner}
                        <div className="report-page__unavailable">
                            {!message && <p>Förfrågan finns inte eller är inte tillgänglig</p>}
                            <Link to="/forfragningar" replace>
                                Till Mätförfrågningar
                            </Link>
                        </div>
                    </>
                ) : !request ? (
                    loadError ? (
                        <ErrorBanner
                            title="Förfrågan kunde inte hämtas"
                            message={loadError}
                            onRetry={reload}
                            retrying={loading}
                        />
                    ) : (
                        <RequestSkeleton />
                    )
                ) : (
                    <>
                        {notice && <Notice>{notice}</Notice>}
                        {banner}

                        <RequestCard request={request} myId={me?.id ?? null} people={isCoordinator ? people : null} />

                        <div className="report-actions">
                            {canAccept && (
                                <Button
                                    onClick={() => void run('accept')}
                                    loading={running === 'accept'}
                                    disabled={running !== null}
                                >
                                    <CheckIcon />
                                    Acceptera
                                </Button>
                            )}
                            {canPerform && running === null && (
                                <Link
                                    ref={performRef}
                                    to={`/forfragningar/${request.id}/utfor`}
                                    className="button button--primary"
                                >
                                    Utför mätning
                                </Link>
                            )}
                            {request.status === 'COMPLETED' && request.resultReportId !== null && (
                                <Link to={`/rapporter/${request.resultReportId}`} className="button button--primary">
                                    <ClipboardIcon />
                                    Visa mätningen
                                </Link>
                            )}
                            {/* A USER may not be allowed to read the source report; its page then says so. */}
                            {request.sourceReportId !== null && (
                                <Link to={`/rapporter/${request.sourceReportId}`} className="button button--secondary">
                                    Visa tidigare rapport
                                </Link>
                            )}
                            {canCancel && (
                                <Button
                                    ref={cancelRef}
                                    variant="danger-outline"
                                    onClick={() => setConfirmingCancel(true)}
                                    loading={running === 'cancel'}
                                    disabled={running !== null}
                                >
                                    <WarningIcon />
                                    Avbryt förfrågan
                                </Button>
                            )}
                        </div>
                    </>
                )}
            </div>

            <ConfirmDialog
                open={confirmingCancel}
                title="Avbryta förfrågan?"
                message="Ingen kan utföra mätningen efter det. Det går inte att ångra."
                confirmLabel="Avbryt förfrågan"
                cancelLabel="Behåll förfrågan"
                confirmVariant="danger"
                onConfirm={() => {
                    setConfirmingCancel(false)
                    void run('cancel')
                }}
                onCancel={() => {
                    setConfirmingCancel(false)
                    requestAnimationFrame(() => cancelRef.current?.focus())
                }}
            />
        </>
    )
}

// Names for AGENT and ADMIN. null while loading; empty when they cannot be fetched, which must not stop the page.
// TODO: the names should come with the request from the backend. Eligible assignees only covers active people,
// and a USER may not read it at all.
function usePeople(enabled: boolean): RecipientResponse[] | null {
    const [people, setPeople] = useState<RecipientResponse[] | null>(null)

    useEffect(() => {
        if (!enabled) return
        const controller = new AbortController()
        listAllEligibleAssignees(controller.signal)
            .then((loaded) => {
                if (!controller.signal.aborted) setPeople(loaded)
            })
            .catch(() => {
                if (!controller.signal.aborted) setPeople([])
            })
        return () => controller.abort()
    }, [enabled])

    return people
}

type RequestCardProps = {
    request: MeasurementRequestResponse
    myId: Id | null
    // null: names are loading, or the user is a USER and gets neutral texts instead.
    people: RecipientResponse[] | null
}

function RequestCard({ request, myId, people }: RequestCardProps) {
    const isCoordinator = hasRole(useCurrentUserRole(), 'AGENT')

    function nameOf(id: Id): string {
        if (id === myId) return 'dig'
        if (!people) return '…'
        const person = people.find((candidate) => candidate.id === id)
        return person ? `${person.firstName} ${person.lastName}` : 'Okänd användare'
    }

    const { assignedTo, completedAt } = request
    let recipient = 'Till alla'
    if (request.assignmentType === 'INDIVIDUAL' && assignedTo !== null) recipient = `Till ${nameOf(assignedTo)}`
    const acceptedBy =
        request.assignmentType === 'BROADCAST' && assignedTo !== null ? `Accepterad av ${nameOf(assignedTo)}` : undefined

    return (
        <section className="summary-card" aria-label="Förfrågan">
            <div className="request-heading">
                <RequestStatusBadge status={request.status} />
                <h2 className="report-heading__title">{reportTitle(request)}</h2>
                <p className="report-heading__time">
                    Skapad{' '}
                    <time dateTime={request.createdAt}>
                        {formatDayHeading(request.createdAt).toLowerCase()}, {formatTime(request.createdAt)}
                    </time>
                </p>
            </div>
            <div className="summary-card__panel">
                <LocationMap
                    position={{ latitude: request.latitude, longitude: request.longitude }}
                    editing={false}
                    onChange={() => {}}
                />
            </div>
            <StaticSummaryRow icon={<CommentIcon />} value={request.message} hiddenLabel="Meddelande" multiline />
            <StaticSummaryRow
                icon={<ProfileIcon />}
                value={isCoordinator ? `Från ${nameOf(request.requestedBy)}` : 'Förfrågan från arbetsledningen'}
            />
            <StaticSummaryRow icon={<UsersIcon />} value={recipient} detail={acceptedBy} />
            {completedAt && (
                <StaticSummaryRow
                    icon={<CheckIcon />}
                    value="Mätningen är utförd"
                    detail={
                        <time dateTime={completedAt}>
                            {formatDayHeading(completedAt)}, {formatTime(completedAt)}
                        </time>
                    }
                />
            )}
        </section>
    )
}

function RequestSkeleton() {
    return (
        <div role="status">
            <span className="visually-hidden">Hämtar förfrågan…</span>
            <div className="summary-card" aria-hidden="true">
                <span className="report-page__skeleton-line" />
                <span className="report-page__skeleton-map" />
                <span className="report-page__skeleton-line" />
                <span className="report-page__skeleton-line" />
            </div>
        </div>
    )
}

export default RequestPage
