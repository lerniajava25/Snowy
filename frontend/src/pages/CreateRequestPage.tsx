import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { getSessionId, getCurrentUser } from '../auth/session'
import { DEFAULT_CENTER, DEFAULT_ZOOM } from '../components/map/mapSetup'
import LocationMap from '../components/report/LocationMap'
import { ReportRowSkeleton } from '../components/report/ReportDayList'
import ReportThumbnail from '../components/report/ReportThumbnail'
import { reportTitle } from '../components/report/reportTitle'
import { confirmedSurfaceLabel, type Coordinates } from '../components/report/types'
import { InfoIcon } from '../components/icons'
import Button from '../components/ui/Button'
import ConfirmDialog from '../components/ui/ConfirmDialog'
import ErrorBanner from '../components/ui/ErrorBanner'
import InlineError from '../components/ui/InlineError'
import PageHeader from '../components/ui/PageHeader'
import { useFocusTitle } from '../hooks/useFocusTitle'
import { useGoBack } from '../hooks/useGoBack'
import { applyMeasurementRequest } from '../hooks/useMeasurementRequests'
import { ApiError } from '../services/api'
import { getErrorMessage } from '../services/errorMessages'
import { createMeasurementRequest, listAllMeasurementRequests } from '../services/measurementRequests'
import { getReport } from '../services/reports'
import type { CreateMeasurementRequest, Id, MeasurementRequestResponse, ReportResponse } from '../types/api'
import { formatDayTime, formatSnowDepth } from '../utils/format'
import { parseId } from '../utils/id'
import { codePointLength } from '../utils/text'
import type { RequestLocationState } from './RequestPage'
import './NewReportPage.css'
import './ReportPage.css'
import '../components/requests/requests.css'

// Contract: 1..1000 characters, not blank.
const MAX_MESSAGE_LENGTH = 1000

// Set by MapPage: the middle of the map the user was looking at.
export type CreateRequestLocationState = { position: Coordinates } | null

// AGENT and ADMIN only. /rapporter/:id/forfragan asks for a new measurement where a report was made, and
// /forfragningar/ny for one at a place chosen on the map.
function CreateRequestPage() {
    const { id: idText } = useParams()
    if (idText === undefined) return <CreateRequestOnMap />
    const id = parseId(idText)
    return <CreateRequest key={id} id={id} />
}

function CreateRequestOnMap() {
    const goBack = useGoBack('/forfragningar')
    const titleRef = useFocusTitle()
    const state = useLocation().state as CreateRequestLocationState
    const [latitude, longitude] = DEFAULT_CENTER

    return (
        <>
            <PageHeader title="Ny förfrågan" titleRef={titleRef} onBack={goBack} />
            <RequestForm report={null} startPosition={state?.position ?? { latitude, longitude }} />
        </>
    )
}

function CreateRequest({ id }: { id: Id | null }) {
    const goBack = useGoBack(id === null ? '/forfragningar' : `/rapporter/${id}`)
    const titleRef = useFocusTitle()
    const [report, setReport] = useState<ReportResponse | null>(null)
    const [unavailable, setUnavailable] = useState(id === null)
    const [loadError, setLoadError] = useState<string | null>(null)
    const [loading, setLoading] = useState(true)
    const [attempt, setAttempt] = useState(0)

    useEffect(() => {
        if (id === null) return
        const controller = new AbortController()
        getReport(id, controller.signal)
            .then((loaded) => {
                if (!controller.signal.aborted) setReport(loaded)
            })
            .catch((error: unknown) => {
                if (controller.signal.aborted) return
                // 401: the session has ended and RequireAuth shows the login page.
                if (error instanceof ApiError && error.status === 401) return
                if (error instanceof ApiError && error.status === 404) setUnavailable(true)
                else setLoadError(getErrorMessage(error))
                setLoading(false)
            })
        return () => controller.abort()
    }, [id, attempt])

    return (
        <>
            <PageHeader title="Ny förfrågan" titleRef={titleRef} onBack={goBack} />
            {report ? (
                <RequestForm report={report} startPosition={report} />
            ) : (
                <div className="page">
                    {unavailable ? (
                        <div className="report-page__unavailable">
                            <p>Mätningen finns inte eller är inte tillgänglig</p>
                            <Link to="/forfragningar" replace>
                                Till Uppdrag
                            </Link>
                        </div>
                    ) : !loadError ? (
                        <div role="status">
                            <span className="visually-hidden">Hämtar mätningen…</span>
                            <ReportRowSkeleton />
                        </div>
                    ) : (
                        <ErrorBanner
                            title="Mätningen kunde inte hämtas"
                            message={loadError}
                            onRetry={() => {
                                setLoading(true)
                                setAttempt((current) => current + 1)
                            }}
                            retrying={loading}
                        />
                    )}
                </div>
            )}
        </>
    )
}

type SubmitError = { title: string; message: string; retryLabel?: string }

function isUncertain(error: unknown): boolean {
    return !(error instanceof ApiError) || (error.status >= 200 && error.status < 300)
}

// A sent request whose answer never arrived, so it may or may not exist.
type UncertainAttempt = { body: CreateMeasurementRequest; sentAt: number }

function startAttempt(body: CreateMeasurementRequest): UncertainAttempt {
    return { body, sentAt: Date.now() }
}

// The device's clock may differ this much from the server's.
const CLOCK_TOLERANCE_MS = 5 * 60 * 1000

function isSameRequest(a: CreateMeasurementRequest, b: MeasurementRequestResponse): boolean {
    return (
        a.message === b.message &&
        a.latitude === b.latitude &&
        a.longitude === b.longitude &&
        (a.sourceReportId ?? null) === b.sourceReportId
    )
}

function isCreatedBy(attempt: UncertainAttempt, request: MeasurementRequestResponse): boolean {
    return (
        request.requestedBy === getCurrentUser()?.id &&
        Date.parse(request.createdAt) >= attempt.sentAt - CLOCK_TOLERANCE_MS &&
        isSameRequest(attempt.body, request)
    )
}

function toSubmitError(error: unknown): SubmitError {
    const title = 'Förfrågan kunde inte skapas'
    // No readable answer: the request may exist, and sending again could create a second one.
    if (isUncertain(error)) {
        return {
            title: 'Vi vet inte om förfrågan skapades',
            message: 'Vi fick inget svar från servern. Om du skickar igen kontrollerar vi först om den redan finns.',
            retryLabel: 'Skicka igen',
        }
    }
    if (error instanceof ApiError && error.status === 503) {
        return { title, message: 'Det går inte att skapa förfrågningar just nu. Försök igen om en stund.' }
    }
    if (error instanceof ApiError && error.status === 404) {
        return { title, message: 'Mätningen finns inte längre eller är inte tillgänglig.' }
    }
    return { title, message: getErrorMessage(error) ?? 'Något gick fel. Försök igen.' }
}

type ResendQuestion = { text: string; candidate?: MeasurementRequestResponse }

type RequestFormProps = {
    // The report the request is about; its position is used as it is. null: the user chooses the position.
    report: ReportResponse | null
    startPosition: Coordinates
}

function RequestForm({ report, startPosition }: RequestFormProps) {
    const navigate = useNavigate()
    const [position, setPosition] = useState(startPosition)
    const [message, setMessage] = useState('')
    const [messageError, setMessageError] = useState<string | null>(null)
    const [submitError, setSubmitError] = useState<SubmitError | null>(null)
    const [submitting, setSubmitting] = useState(false)

    // Kept until the form closes: a later definite failure says nothing about these.
    const uncertainAttempts = useRef<UncertainAttempt[]>([])
    // Why sending again needs the user's confirmation, and a request that may be the earlier one; null when
    // nothing is asked.
    const [resendQuestion, setResendQuestion] = useState<ResendQuestion | null>(null)

    const messageRef = useRef<HTMLTextAreaElement>(null)
    const bannerRef = useRef<HTMLDivElement>(null)
    // Someone who has left the form is not pulled to the new request when the POST finishes.
    const mountedRef = useRef(false)
    useEffect(() => {
        mountedRef.current = true
        return () => {
            mountedRef.current = false
        }
    }, [])
    useEffect(() => {
        if (submitError) bannerRef.current?.focus()
    }, [submitError])

    async function submit(resendConfirmed = false) {
        if (submitting) return
        const text = message.trim()
        const tooLong = codePointLength(text) > MAX_MESSAGE_LENGTH
        if (!text) setMessageError('Skriv ett meddelande.')
        else setMessageError(tooLong ? `Meddelandet är för långt. Använd högst ${MAX_MESSAGE_LENGTH} tecken.` : null)
        setSubmitError(null)
        if (!text || tooLong) return messageRef.current?.focus()

        // Always to everyone: the app does not offer requests to one person.
        const body: CreateMeasurementRequest = {
            ...(report ? { sourceReportId: report.id } : {}),
            assignmentType: 'BROADCAST',
            latitude: position.latitude,
            longitude: position.longitude,
            message: text,
        }
        setSubmitting(true)
        if (uncertainAttempts.current.length > 0 && !resendConfirmed) {
            await reconcile(body)
            if (mountedRef.current) setSubmitting(false)
            return
        }

        const attempt = startAttempt(body)
        // The session the request is sent in, so the answer never reaches another one.
        const sessionId = getSessionId()
        try {
            const created = await createMeasurementRequest(body)
            if (mountedRef.current) showCreated(created, sessionId)
            else applyMeasurementRequest(created.id, created, sessionId)
        } catch (error) {
            if (isUncertain(error)) uncertainAttempts.current.push(attempt)
            // Everything the user entered stays.
            setSubmitting(false)
            handleSubmitError(error)
        }
    }

    // Also for a request found after a lost answer: the board and the map show it without waiting for a refresh.
    function showCreated(created: MeasurementRequestResponse, sessionId: string | null) {
        applyMeasurementRequest(created.id, created, sessionId)
        const state: RequestLocationState = { notice: 'created' }
        // Replace: going back from the request leads to where the form was opened, not to an empty form.
        navigate(`/forfragningar/${created.id}`, { replace: true, state })
    }

    // Looks for an earlier attempt whose answer was lost, so the same request is not created twice. A request that
    // looks like it may also be one the user made on purpose, so the user decides: open it, or send a new one.
    async function reconcile(body: CreateMeasurementRequest): Promise<void> {
        try {
            const requests = await listAllMeasurementRequests()
            if (!mountedRef.current) return
            const candidates = requests.filter((request) =>
                uncertainAttempts.current.some((attempt) => isCreatedBy(attempt, request)),
            )
            const same = candidates.find((request) => isSameRequest(body, request))
            const candidate = same ?? candidates[0]
            if (candidate) {
                setResendQuestion({
                    text: same
                        ? 'Du har nyss skapat en likadan förfrågan. Det kan vara den du skickade. Vill du öppna den eller skicka en ny?'
                        : 'Du har nyss skapat en förfrågan som kan vara den du skickade, men utan dina senaste ändringar. Vill du öppna den eller skicka en ny?',
                    candidate,
                })
                return
            }
            setResendQuestion({
                text: 'Vi hittar inte den första förfrågan, men den kan fortfarande vara på väg. Om du skickar igen kan det bli två.',
            })
        } catch (error) {
            // 401: the session has ended and RequireAuth shows the login page.
            if (error instanceof ApiError && error.status === 401) return
            setResendQuestion({
                text: 'Vi kunde inte kontrollera om den första förfrågan skapades. Om du skickar igen kan det bli två.',
            })
        }
    }

    function resend() {
        setResendQuestion(null)
        void submit(true)
    }

    function handleSubmitError(error: unknown) {
        if (error instanceof ApiError) {
            // 401: the session has ended and RequireAuth shows the login page.
            if (error.status === 401) return
            if (error.fieldErrors.some(({ field }) => field === 'message')) setMessageError('Kontrollera meddelandet.')
        }
        setSubmitError(toSubmitError(error))
    }

    function handleSubmit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault()
        void submit()
    }

    return (
        <form className="page request-form" onSubmit={handleSubmit} noValidate>
            {submitError && (
                <ErrorBanner
                    ref={bannerRef}
                    title={submitError.title}
                    message={submitError.message}
                    onRetry={() => void submit()}
                    retryLabel={submitError.retryLabel}
                />
            )}

            <ConfirmDialog
                open={resendQuestion !== null}
                title="Skicka förfrågan igen?"
                message={resendQuestion?.text}
                {...(resendQuestion?.candidate
                    ? {
                          confirmLabel: 'Öppna förfrågan',
                          onConfirm: () => showCreated(resendQuestion.candidate!, getSessionId()),
                          alternativeLabel: 'Skicka en ny',
                      }
                    : { confirmLabel: 'Skicka igen', onConfirm: resend })}
                onAlternative={resend}
                cancelLabel="Avbryt"
                onCancel={() => setResendQuestion(null)}
            />

            <section className="request-form__place" aria-labelledby="request-place-title">
                {/* Read by screen readers only: the place name and the map say what this part is. */}
                <h2 id="request-place-title" className="visually-hidden">
                    Plats
                </h2>
                {report ? (
                    <div className="measurement-summary">
                        <ReportThumbnail reportId={report.id} />
                        <div className="measurement-summary__text">
                            <p className="measurement-summary__title">Från mätning: {reportTitle(report)}</p>
                            <p className="measurement-summary__details">
                                {[
                                    formatSnowDepth(report.snowDepthCm),
                                    confirmedSurfaceLabel(report),
                                    formatDayTime(report.createdAt).toLowerCase(),
                                ]
                                    .filter(Boolean)
                                    .join(' · ')}
                            </p>
                        </div>
                    </div>
                ) : (
                    <p className="report-card__text">
                        {/* Follows the pin. */}
                        <span className="request-form__place-name" aria-live="polite">
                            {reportTitle(position)}
                        </span>
                        Tryck på kartan eller dra nålen dit mätningen ska göras.
                    </p>
                )}
                <LocationMap
                    position={position}
                    editing={!report && !submitting}
                    // Zoomed out when choosing: the place can be anywhere in the municipality.
                    zoom={report ? undefined : DEFAULT_ZOOM}
                    onChange={setPosition}
                />
            </section>

            <div className="text-field">
                <label htmlFor="request-message" className="request-form__label">
                    Vad ska mätas?
                </label>
                <textarea
                    ref={messageRef}
                    id="request-message"
                    className="text-field__input request-form__message"
                    placeholder={report ? 'T.ex. mät igen efter plogningen' : 'T.ex. mät snödjupet på bron mot E4:an'}
                    required
                    value={message}
                    readOnly={submitting}
                    onChange={(event) => {
                        setMessage(event.target.value)
                        setMessageError(null)
                    }}
                    aria-invalid={messageError ? true : undefined}
                    aria-describedby={messageError ? 'request-message-count request-message-error' : 'request-message-count'}
                />
                <p id="request-message-count" className="summary-comment__count">
                    {codePointLength(message)} / {MAX_MESSAGE_LENGTH} tecken
                </p>
                {messageError && <InlineError id="request-message-error">{messageError}</InlineError>}
            </div>

            <p className="request-form__info">
                <InfoIcon />
                <span>
                    Förfrågan hamnar under <strong>Väntar</strong> och alla i organisationen kan ta den.
                </span>
            </p>

            <Button type="submit" loading={submitting}>
                {submitting ? 'Skickar…' : 'Skicka förfrågan'}
            </Button>
        </form>
    )
}

export default CreateRequestPage
