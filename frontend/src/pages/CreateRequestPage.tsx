import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { DEFAULT_CENTER, DEFAULT_ZOOM } from '../components/map/mapSetup'
import LocationMap from '../components/report/LocationMap'
import { ReportRowSkeleton } from '../components/report/ReportDayList'
import { reportTitle } from '../components/report/reportTitle'
import type { Coordinates } from '../components/report/types'
import Button from '../components/ui/Button'
import ErrorBanner from '../components/ui/ErrorBanner'
import InlineError from '../components/ui/InlineError'
import PageHeader from '../components/ui/PageHeader'
import { useFocusTitle } from '../hooks/useFocusTitle'
import { useGoBack } from '../hooks/useGoBack'
import { ApiError } from '../services/api'
import { getErrorMessage } from '../services/errorMessages'
import { createMeasurementRequest } from '../services/measurementRequests'
import { getReport } from '../services/reports'
import type { Id, ReportResponse } from '../types/api'
import { formatDayHeading, formatTime } from '../utils/format'
import { parseId } from '../utils/id'
import { codePointLength } from '../utils/text'
import type { RequestLocationState } from './RequestPage'
import './NewReportPage.css'
import './ReportPage.css'
import '../components/requests/requests.css'

// Contract: 1..1000 characters, not blank.
const MAX_MESSAGE_LENGTH = 1000

// AGENT and ADMIN only. /rapporter/:id/forfragan asks for a new measurement where a report was made, and
// /forfragningar/ny for one at a place chosen on the map.
function CreateRequestPage() {
    const { id: idText } = useParams()
    if (idText === undefined) return <CreateRequestOnMap />
    const id = parseId(idText)
    return <CreateRequest key={id} id={id} />
}

function CreateRequestOnMap() {
    const goBack = useGoBack('/rapporter')
    const titleRef = useFocusTitle()
    const [latitude, longitude] = DEFAULT_CENTER

    return (
        <>
            <PageHeader title="Ny mätförfrågan" titleRef={titleRef} onBack={goBack} />
            <RequestForm report={null} startPosition={{ latitude, longitude }} onCancel={goBack} />
        </>
    )
}

function CreateRequest({ id }: { id: Id | null }) {
    const goBack = useGoBack(id === null ? '/rapporter' : `/rapporter/${id}`)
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
            <PageHeader title="Be om ny mätning" titleRef={titleRef} onBack={goBack} />
            {report ? (
                <RequestForm report={report} startPosition={report} onCancel={goBack} />
            ) : (
                <div className="page">
                    {unavailable ? (
                        <div className="report-page__unavailable">
                            <p>Rapporten finns inte eller är inte tillgänglig</p>
                            <Link to="/rapporter" replace>
                                Till Rapporter
                            </Link>
                        </div>
                    ) : !loadError ? (
                        <div role="status">
                            <span className="visually-hidden">Hämtar rapporten…</span>
                            <ReportRowSkeleton />
                        </div>
                    ) : (
                        <ErrorBanner
                            title="Rapporten kunde inte hämtas"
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
            message: 'Vi fick inget svar från servern. Kontrollera listan Mätförfrågningar innan du skickar igen.',
            retryLabel: 'Skicka igen',
        }
    }
    if (error.status === 503) {
        return { title, message: 'Det går inte att skapa mätförfrågningar just nu. Försök igen om en stund.' }
    }
    if (error.status === 404) return { title, message: 'Rapporten finns inte längre eller är inte tillgänglig.' }
    return { title, message: getErrorMessage(error) ?? 'Något gick fel. Försök igen.' }
}

type RequestFormProps = {
    // The report the request is about; its position is used as it is. null: the user chooses the position.
    report: ReportResponse | null
    startPosition: Coordinates
    onCancel: () => void
}

function RequestForm({ report, startPosition, onCancel }: RequestFormProps) {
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
            if (!mountedRef.current) return
            const state: RequestLocationState = { notice: 'created' }
            // Replace: going back from the request leads to the report or Rapporter, not to an empty form.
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

            <div className="request-form__source">
                {/* Follows the pin. */}
                <h2 className="report-heading__title" aria-live="polite">
                    {reportTitle(position)}
                </h2>
                <p className="report-heading__time">
                    {report
                        ? `Samma plats som rapporten från ${formatDayHeading(report.createdAt).toLowerCase()}, ${formatTime(report.createdAt)}`
                        : 'Tryck på kartan eller dra nålen dit mätningen ska göras.'}
                </p>
            </div>
            {!report && (
                <div className="request-form__map">
                    {/* Zoomed out: the place can be anywhere in the municipality. */}
                    <LocationMap
                        position={position}
                        editing={!submitting}
                        zoom={DEFAULT_ZOOM}
                        onChange={setPosition}
                    />
                </div>
            )}

            <div className="text-field">
                <label htmlFor="request-message" className="request-form__label">
                    Meddelande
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

            <p className="report-card__text">
                Förfrågan skickas till alla. Den som accepterar först gör mätningen.
            </p>

            <div className="report-actions">
                <Button type="submit" loading={submitting}>
                    {submitting ? 'Skickar…' : 'Skicka förfrågan'}
                </Button>
                <Button variant="secondary" onClick={onCancel} disabled={submitting}>
                    Tillbaka
                </Button>
            </div>
        </form>
    )
}

export default CreateRequestPage
