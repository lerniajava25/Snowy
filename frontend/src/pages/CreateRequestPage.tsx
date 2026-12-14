import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ReportRowSkeleton } from '../components/report/ReportDayList'
import { reportTitle } from '../components/report/reportTitle'
import Button from '../components/ui/Button'
import ErrorBanner from '../components/ui/ErrorBanner'
import InlineError from '../components/ui/InlineError'
import PageHeader from '../components/ui/PageHeader'
import SelectField from '../components/ui/SelectField'
import Spinner from '../components/ui/Spinner'
import { useFocusTitle } from '../hooks/useFocusTitle'
import { useGoBack } from '../hooks/useGoBack'
import { ApiError } from '../services/api'
import { getErrorMessage } from '../services/errorMessages'
import { createMeasurementRequest, listAllEligibleAssignees } from '../services/measurementRequests'
import { getReport } from '../services/reports'
import type { AssignmentType, Id, RecipientResponse, ReportResponse } from '../types/api'
import { formatDayHeading, formatTime } from '../utils/format'
import { parseId } from '../utils/id'
import type { RequestLocationState } from './RequestPage'
import './NewReportPage.css'
import './ReportPage.css'
import '../components/requests/requests.css'

// Contract: 1..1000 characters, not blank.
const MAX_MESSAGE_LENGTH = 1000

const ASSIGNMENTS: { type: AssignmentType; label: string }[] = [
    { type: 'BROADCAST', label: 'Alla' },
    { type: 'INDIVIDUAL', label: 'En specifik person' },
]

// /rapporter/:id/forfragan, AGENT and ADMIN only: asks for a new measurement where a report was made.
function CreateRequestPage() {
    const { id: idText } = useParams()
    const id = parseId(idText)
    return <CreateRequest key={id} id={id} />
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
                <RequestForm report={report} onCancel={goBack} />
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

function RequestForm({ report, onCancel }: { report: ReportResponse; onCancel: () => void }) {
    const navigate = useNavigate()
    const [message, setMessage] = useState('')
    const [messageError, setMessageError] = useState<string | null>(null)
    const [assignmentType, setAssignmentType] = useState<AssignmentType>('BROADCAST')
    const [assignedTo, setAssignedTo] = useState<Id | null>(null)
    const [personError, setPersonError] = useState<string | null>(null)
    const [submitError, setSubmitError] = useState<SubmitError | null>(null)
    const [submitting, setSubmitting] = useState(false)
    const people = useEligibleAssignees(assignmentType === 'INDIVIDUAL')

    const messageRef = useRef<HTMLTextAreaElement>(null)
    const personRef = useRef<HTMLSelectElement>(null)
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
        const needsPerson = assignmentType === 'INDIVIDUAL' && assignedTo === null
        setMessageError(text ? null : 'Skriv ett meddelande.')
        setPersonError(needsPerson ? 'Välj en person.' : null)
        setSubmitError(null)
        if (!text) return messageRef.current?.focus()
        if (needsPerson) return personRef.current?.focus()

        setSubmitting(true)
        try {
            const base = { sourceReportId: report.id, latitude: report.latitude, longitude: report.longitude, message: text }
            const created = await createMeasurementRequest(
                assignmentType === 'INDIVIDUAL' && assignedTo !== null
                    ? { ...base, assignmentType: 'INDIVIDUAL', assignedTo }
                    : { ...base, assignmentType: 'BROADCAST' },
            )
            if (!mountedRef.current) return
            const state: RequestLocationState = { notice: 'created' }
            // Replace: going back from the request leads to the report, not to an empty form.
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
            const fields = error.fieldErrors.map((fieldError) => fieldError.field)
            const personRejected = error.code === 'RECIPIENT_NOT_ELIGIBLE' || fields.includes('assignedTo')
            if (fields.includes('message')) setMessageError('Kontrollera meddelandet.')
            if (personRejected) {
                setPersonError('Personen kan inte väljas. Välj någon annan.')
                requestAnimationFrame(() => personRef.current?.focus())
                return
            }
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
                <h2 className="report-heading__title">{reportTitle(report)}</h2>
                <p className="report-heading__time">
                    Samma plats som rapporten från {formatDayHeading(report.createdAt).toLowerCase()},{' '}
                    {formatTime(report.createdAt)}
                </p>
            </div>

            <div className="text-field">
                <label htmlFor="request-message" className="request-form__label">
                    Meddelande
                </label>
                <textarea
                    ref={messageRef}
                    id="request-message"
                    className="text-field__input request-form__message"
                    maxLength={MAX_MESSAGE_LENGTH}
                    placeholder="T.ex. mät igen efter plogningen"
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
                    {message.length} / {MAX_MESSAGE_LENGTH} tecken
                </p>
                {messageError && <InlineError id="request-message-error">{messageError}</InlineError>}
            </div>

            <fieldset className="surface-field" disabled={submitting}>
                <legend className="surface-field__title">Vem ska mäta?</legend>
                <p className="report-card__text">
                    Om du frågar alla får den som accepterar först förfrågan.
                </p>
                {ASSIGNMENTS.map(({ type, label }) => (
                    <label key={type} className="surface-option">
                        <input
                            type="radio"
                            name="assignment"
                            className="surface-option__input"
                            value={type}
                            checked={assignmentType === type}
                            onChange={() => {
                                setAssignmentType(type)
                                setPersonError(null)
                            }}
                        />
                        <span className="surface-option__label">{label}</span>
                    </label>
                ))}

                {assignmentType === 'INDIVIDUAL' && people.error && (
                    <ErrorBanner
                        title="Personerna kunde inte hämtas"
                        message={people.error}
                        onRetry={people.retry}
                        retrying={people.loading}
                    />
                )}
                {assignmentType === 'INDIVIDUAL' && !people.error && people.loading && (
                    <p className="request-form__people-status" role="status">
                        <Spinner decorative />
                        Hämtar personer…
                    </p>
                )}
                {assignmentType === 'INDIVIDUAL' && people.items && (
                    <SelectField
                        ref={personRef}
                        id="request-person"
                        label="Person"
                        value={assignedTo ?? ''}
                        onChange={(event) => {
                            setAssignedTo(event.target.value ? Number(event.target.value) : null)
                            setPersonError(null)
                        }}
                        error={personError ?? undefined}
                    >
                        <option value="">Välj person</option>
                        {people.items.map(({ id, firstName, lastName }) => (
                            <option key={id} value={id}>
                                {firstName} {lastName}
                            </option>
                        ))}
                    </SelectField>
                )}
                {personError && !people.items && <InlineError id="request-person-missing">{personError}</InlineError>}
            </fieldset>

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

// The people a request can be sent to, fetched when "En specifik person" is first chosen.
function useEligibleAssignees(needed: boolean) {
    const [items, setItems] = useState<RecipientResponse[] | null>(null)
    const [error, setError] = useState<string | null>(null)
    const [attempt, setAttempt] = useState(0)
    const [failedAttempt, setFailedAttempt] = useState<number | null>(null)
    const load = needed && items === null

    useEffect(() => {
        if (!load) return
        const controller = new AbortController()
        listAllEligibleAssignees(controller.signal)
            .then((loaded) => {
                if (controller.signal.aborted) return
                setItems(loaded)
                setError(null)
            })
            .catch((loadError: unknown) => {
                if (controller.signal.aborted) return
                if (loadError instanceof ApiError && loadError.status === 401) return
                // The backend may lack this list; the general 400 and 404 texts would not help the user.
                const missing = loadError instanceof ApiError && (loadError.status === 400 || loadError.status === 404)
                setError(
                    missing
                        ? 'Listan är inte tillgänglig just nu. Du kan skicka till alla i stället.'
                        : getErrorMessage(loadError),
                )
                setFailedAttempt(attempt)
            })
        return () => controller.abort()
    }, [load, attempt])

    return { items, error, loading: load && failedAttempt !== attempt, retry: () => setAttempt((current) => current + 1) }
}

export default CreateRequestPage
