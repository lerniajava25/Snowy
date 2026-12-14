import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { DEFAULT_CENTER, DEFAULT_ZOOM } from '../components/map/mapSetup'
import LocationMap from '../components/report/LocationMap'
import { ReportRowSkeleton } from '../components/report/ReportDayList'
import ReportThumbnail from '../components/report/ReportThumbnail'
import { reportTitle } from '../components/report/reportTitle'
import { confirmedSurfaceLabel, type Coordinates } from '../components/report/types'
import { InfoIcon } from '../components/icons'
import Button from '../components/ui/Button'
import ErrorBanner from '../components/ui/ErrorBanner'
import InlineError from '../components/ui/InlineError'
import PageHeader from '../components/ui/PageHeader'
import { useFocusTitle } from '../hooks/useFocusTitle'
import { useGoBack } from '../hooks/useGoBack'
import { applyMeasurementRequest } from '../hooks/useMeasurementRequests'
import { ApiError } from '../services/api'
import { getErrorMessage } from '../services/errorMessages'
import { createMeasurementRequest } from '../services/measurementRequests'
import { getReport } from '../services/reports'
import type { Id, ReportResponse } from '../types/api'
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

function toSubmitError(error: unknown): SubmitError {
    const title = 'Förfrågan kunde inte skapas'
    // No readable answer: the request may exist, and sending again could create a second one.
    if (!(error instanceof ApiError) || (error.status >= 200 && error.status < 300)) {
        return {
            title: 'Vi vet inte om förfrågan skapades',
            message: 'Vi fick inget svar från servern. Kontrollera listan Uppdrag innan du skickar igen.',
            retryLabel: 'Skicka igen',
        }
    }
    if (error.status === 503) {
        return { title, message: 'Det går inte att skapa förfrågningar just nu. Försök igen om en stund.' }
    }
    if (error.status === 404) return { title, message: 'Mätningen finns inte längre eller är inte tillgänglig.' }
    return { title, message: getErrorMessage(error) ?? 'Något gick fel. Försök igen.' }
}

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

    async function submit() {
        if (submitting) return
        const text = message.trim()
        const tooLong = codePointLength(text) > MAX_MESSAGE_LENGTH
        if (!text) setMessageError('Skriv ett meddelande.')
        else setMessageError(tooLong ? `Meddelandet är för långt. Använd högst ${MAX_MESSAGE_LENGTH} tecken.` : null)
        setSubmitError(null)
        if (!text || tooLong) return messageRef.current?.focus()

        setSubmitting(true)
        try {
            // Always to everyone: the app does not offer requests to one person.
            const created = await createMeasurementRequest({
                ...(report ? { sourceReportId: report.id } : {}),
                assignmentType: 'BROADCAST',
                latitude: position.latitude,
                longitude: position.longitude,
                message: text,
            })
            applyMeasurementRequest(created.id, created)
            if (!mountedRef.current) return
            const state: RequestLocationState = { notice: 'created' }
            // Replace: going back from the request leads to where the form was opened, not to an empty form.
            navigate(`/forfragningar/${created.id}`, { replace: true, state })
        } catch (error) {
            // Everything the user entered stays.
            setSubmitting(false)
            handleSubmitError(error)
        }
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

            <section className="request-form__place" aria-labelledby="request-place-title">
                <h2 id="request-place-title" className="request-form__label">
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
