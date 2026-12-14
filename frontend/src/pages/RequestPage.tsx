import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { hasRole } from '../auth/roles'
import { getCurrentUser, subscribeToSession } from '../auth/session'
import { ClipboardIcon, MapPinIcon, UsersIcon, WarningIcon } from '../components/icons'
import LocationMap from '../components/report/LocationMap'
import { reportTitle } from '../components/report/reportTitle'
import { canAccept, canCancel, canPerform, requestPlace } from '../components/requests/requestInfo'
import RequestStatusBadge from '../components/requests/RequestStatusBadge'
import Button from '../components/ui/Button'
import ConfirmDialog from '../components/ui/ConfirmDialog'
import ErrorBanner from '../components/ui/ErrorBanner'
import Notice from '../components/ui/Notice'
import PageHeader from '../components/ui/PageHeader'
import { useFocusTitle } from '../hooks/useFocusTitle'
import { useGoBack } from '../hooks/useGoBack'
import { useMeasurementRequest } from '../hooks/useMeasurementRequest'
import { usePeople } from '../hooks/usePeople'
import { useRequestActions, type RequestAction } from '../hooks/useRequestActions'
import type { Id, MeasurementRequestResponse, RecipientResponse } from '../types/api'
import { formatDayTime } from '../utils/format'
import { parseId } from '../utils/id'
import './NewReportPage.css'
import './ReportPage.css'
import '../components/requests/requests.css'

// Set by CreateRequestPage after the server has confirmed the new request.
export type RequestLocationState = { notice?: 'created' } | null

// /forfragningar/:id for everyone who may read the request; the backend decides that, and every change as well.
function RequestPage() {
    const { id: idText } = useParams()
    const id = parseId(idText)
    return <RequestDetail key={id} id={id} />
}

function RequestDetail({ id }: { id: Id | null }) {
    const me = useSyncExternalStore(subscribeToSession, getCurrentUser)
    const isCoordinator = hasRole(me?.role ?? null, 'AGENT')
    const location = useLocation()
    const navigate = useNavigate()
    const goBack = useGoBack('/forfragningar')
    const titleRef = useFocusTitle()

    const { request, setRequest, unavailable, setUnavailable, loadError, loading, reload } = useMeasurementRequest(id)
    const people = usePeople(isCoordinator)
    const { running, notice, error, run } = useRequestActions(
        (location.state as RequestLocationState)?.notice === 'created' ? 'Förfrågan är skapad.' : null,
    )
    const [confirmingCancel, setConfirmingCancel] = useState(false)
    const errorRef = useRef<HTMLDivElement>(null)
    const performRef = useRef<HTMLAnchorElement>(null)
    const cancelRef = useRef<HTMLButtonElement>(null)

    // The notice is shown once: coming back to this page later must not show it again.
    useEffect(() => {
        if (location.state) navigate(location.pathname, { replace: true, state: null })
    }, [location.state, location.pathname, navigate])

    useEffect(() => {
        if (error) errorRef.current?.focus()
    }, [error])

    async function runAction(action: RequestAction) {
        if (id === null) return
        const result = await run(action, id)
        if (result.request) setRequest(result.request)
        if (result.request === null) setUnavailable(true)
        // The tapped button is gone: accepting leads on to the measurement, cancelling leaves no action.
        if (result.done) {
            requestAnimationFrame(() => (performRef.current ?? titleRef.current)?.focus({ preventScroll: true }))
        }
    }

    const retry = error?.retry
    const banner = error && (
        <ErrorBanner
            ref={errorRef}
            title={error.title}
            message={error.text}
            onRetry={retry && (() => void runAction(retry.action))}
        />
    )
    const showsActions =
        request !== null &&
        (canAccept(request, me) ||
            canPerform(request, me) ||
            canCancel(request, me) ||
            (request.status === 'COMPLETED' && request.resultReportId !== null))

    return (
        <>
            <PageHeader title="Uppdrag" titleRef={titleRef} onBack={goBack} />
            <div className="page">
                {unavailable ? (
                    <>
                        {banner}
                        <div className="report-page__unavailable">
                            {!error && <p>Förfrågan finns inte eller är inte tillgänglig</p>}
                            <Link to="/forfragningar" replace>
                                Till Uppdrag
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

                        <RequestInfo request={request} myId={me?.id ?? null} isCoordinator={isCoordinator} people={people} />

                        {showsActions && (
                            <div className="request-detail__actions">
                                {canAccept(request, me) && (
                                    <Button
                                        onClick={() => void runAction('accept')}
                                        loading={running?.action === 'accept'}
                                        disabled={running !== null}
                                    >
                                        Ta uppdraget
                                    </Button>
                                )}
                                {canPerform(request, me) && running === null && (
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
                                {canCancel(request, me) && (
                                    <Button
                                        ref={cancelRef}
                                        variant="danger-outline"
                                        onClick={() => setConfirmingCancel(true)}
                                        loading={running?.action === 'cancel'}
                                        disabled={running !== null}
                                    >
                                        <WarningIcon />
                                        Avbryt förfrågan
                                    </Button>
                                )}
                            </div>
                        )}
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
                    void runAction('cancel')
                }}
                onCancel={() => {
                    setConfirmingCancel(false)
                    requestAnimationFrame(() => cancelRef.current?.focus())
                }}
            />
        </>
    )
}

type RequestInfoProps = {
    request: MeasurementRequestResponse
    myId: Id | null
    isCoordinator: boolean
    // null: names are loading, or the user is a USER and gets neutral texts instead.
    people: RecipientResponse[] | null
}

type TimelineStep = { status: MeasurementRequestResponse['status']; title: string; detail?: string }

function RequestInfo({ request, myId, isCoordinator, people }: RequestInfoProps) {
    const { assignedTo, assignmentType, status } = request
    const isOpen = status === 'PENDING' || status === 'IN_PROGRESS'

    // "dig", a name, or undefined when it is not known. The texts then do without it.
    function nameOf(id: Id | null): string | undefined {
        if (id !== null && id === myId) return 'dig'
        const person = people?.find((candidate) => candidate.id === id)
        return person && `${person.firstName} ${person.lastName}`
    }

    const creator = nameOf(request.requestedBy) ?? (isCoordinator ? undefined : 'arbetsledningen')
    const assignee = nameOf(assignedTo)
    const isForAll = assignmentType === 'BROADCAST'

    const steps: TimelineStep[] = [
        {
            status: 'PENDING',
            title: creator ? `Skapad av ${creator}` : 'Skapad',
            detail: formatDayTime(request.createdAt).toLowerCase(),
        },
    ]
    if (status === 'PENDING') {
        steps.push({
            // No colour: it has not happened yet.
            status: 'CANCELLED',
            title: isForAll ? 'Ingen har tagit uppdraget än' : `Väntar på ${assignee ?? 'en person'}`,
            detail: isForAll ? 'Visas under Väntar för alla' : undefined,
        })
    } else if (status !== 'CANCELLED') {
        // The API has no time for when it was taken.
        steps.push({ status: 'IN_PROGRESS', title: assignee ? `Taget av ${assignee}` : 'Uppdraget är taget' })
    }
    if (status === 'COMPLETED') {
        steps.push({
            status: 'COMPLETED',
            title: 'Mätningen är skickad',
            detail: request.completedAt ? formatDayTime(request.completedAt).toLowerCase() : undefined,
        })
    }
    if (status === 'CANCELLED') {
        steps.push({
            status: 'CANCELLED',
            title: 'Förfrågan är avbruten',
            detail: formatDayTime(request.updatedAt).toLowerCase(),
        })
    }

    return (
        <>
            <section className="request-detail__card" aria-label="Förfrågan">
                <RequestStatusBadge status={status} />
                <h2 className="request-detail__message">{request.message}</h2>
                <ul className="request-detail__rows">
                    <li className="request-detail__row">
                        <MapPinIcon />
                        <span>{requestPlace(request) ?? reportTitle(request)}</span>
                        {/* Only open requests have a pin. */}
                        {isOpen && <Link to={`/karta?uppdrag=${request.id}`}>Visa på karta</Link>}
                    </li>
                    <li className="request-detail__row">
                        <UsersIcon />
                        <span>
                            {isForAll
                                ? `${status === 'PENDING' ? 'Öppen för' : 'Skickad till'} alla i organisationen`
                                : `Till ${assignee ?? 'en person'}`}
                        </span>
                    </li>
                    {/* A USER may not be allowed to read the source report; its page then says so. */}
                    {request.sourceReportId !== null && (
                        <li className="request-detail__row">
                            <ClipboardIcon />
                            <Link to={`/rapporter/${request.sourceReportId}`}>Visa tidigare mätning</Link>
                        </li>
                    )}
                </ul>
            </section>

            <LocationMap
                position={{ latitude: request.latitude, longitude: request.longitude }}
                editing={false}
                onChange={() => {}}
            />

            <ol className="request-timeline" aria-label="Händelser">
                {steps.map((step) => (
                    <li
                        key={step.title}
                        className={`request-timeline__step request-timeline__step--${step.status.toLowerCase()}`}
                    >
                        <div>
                            <p className="request-timeline__title">{step.title}</p>
                            {step.detail && <p className="request-timeline__detail">{step.detail}</p>}
                        </div>
                    </li>
                ))}
            </ol>
        </>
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
