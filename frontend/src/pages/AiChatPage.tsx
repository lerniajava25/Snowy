import { type FormEvent, useEffect, useId, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ChevronRightIcon, SendIcon, SparkleIcon } from '../components/icons'
import { findAreaById } from '../components/map/geo'
import ReportDetails from '../components/report/ReportDetails'
import ErrorBanner from '../components/ui/ErrorBanner'
import PageHeader from '../components/ui/PageHeader'
import Spinner from '../components/ui/Spinner'
import { askAgent } from '../services/agent'
import { ApiError } from '../services/api'
import { getErrorMessage } from '../services/errorMessages'
import type { Id } from '../types/api'
import './AiChatPage.css'

type Message = { id: number; from: 'user' | 'ai'; text: string; reportIds: Id[] }

// Shown when the AI service is missing, overloaded or failing; the rest of the app keeps working.
const AI_UNAVAILABLE_MESSAGE = 'Svaret kunde inte hämtas just nu. Försök igen om en stund.'

function chatErrorMessage(error: unknown): string | null {
    if (error instanceof ApiError && [404, 500, 503].includes(error.status)) return AI_UNAVAILABLE_MESSAGE
    return getErrorMessage(error)
}

// /ai-chatt (AGENT and ADMIN; the backend enforces it too). One question at a time to POST /agent/queries.
// The contract keeps no history, so the conversation only lives on this page. The map's "Fråga AI"
// passes the selected area as ?omrade=<id>, which only changes the wording here.
function AiChatPage() {
    const [searchParams] = useSearchParams()
    const area = findAreaById(searchParams.get('omrade'))
    const [messages, setMessages] = useState<Message[]>([])
    const [draft, setDraft] = useState('')
    // The question being answered, or the one that failed (so "Försök igen" can send it again).
    const [pending, setPending] = useState<string | null>(null)
    const [error, setError] = useState<string | null>(null)
    const nextId = useRef(1)
    const controller = useRef<AbortController | null>(null)
    const endRef = useRef<HTMLDivElement>(null)
    const inputId = useId()
    const waiting = pending !== null && error === null

    const suggestions = [
        'Hur ser läget ut idag?',
        'Sammanfatta kommunens rapporter från de senaste 24 timmarna.',
        'Hur mycket nederbörd väntas i genomsnitt per ort de kommande 24 timmarna?',
        'Hur mycket nederbörd per timme väntas i Bergsviken resten av dagen?',
    ]

    // Cancels an unanswered question when leaving the page.
    useEffect(() => () => controller.current?.abort(), [])

    // Keeps the newest message (or the waiting/error state) in view.
    useEffect(() => {
        endRef.current?.scrollIntoView({ block: 'nearest' })
    }, [messages, waiting, error])

    function addMessage(from: Message['from'], text: string, reportIds: Id[] = []) {
        const id = nextId.current++
        setMessages((current) => [...current, { id, from, text, reportIds }])
    }

    function send(question: string) {
        controller.current?.abort()
        const request = new AbortController()
        controller.current = request
        setPending(question)
        setError(null)

        askAgent(question, request.signal)
            .then((response) => {
                if (request.signal.aborted) return
                addMessage('ai', response.answer, response.reportIds)
                setPending(null)
            })
            .catch((askError: unknown) => {
                if (request.signal.aborted) return
                // No message for 401: the session has ended and RequireAuth shows the login page.
                if (askError instanceof ApiError && askError.status === 401) return
                setError(chatErrorMessage(askError) ?? AI_UNAVAILABLE_MESSAGE)
            })
    }

    function ask(question: string) {
        const text = question.trim()
        if (!text || waiting) return
        // A new question replaces one that failed; the failed one stays visible in the conversation.
        addMessage('user', text)
        setDraft('')
        send(text)
    }

    function onSubmit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault()
        ask(draft)
    }

    return (
        <>
            <PageHeader title="Chatt" showBack={false} />
            <div className="page ai-chat">
                {messages.length === 0 ? (
                    <section className="ai-chat__intro" aria-labelledby={`${inputId}-intro`}>
                        <span className="ai-chat__intro-icon" aria-hidden="true">
                            <SparkleIcon />
                        </span>
                        <h2 id={`${inputId}-intro`} className="ai-chat__intro-title">
                            {area ? `Väderfrågor nära ${area.name}` : 'Rapporter och väder'}
                        </h2>
                        <p className="ai-chat__intro-text">
                            Fråga om kommunens rapporter eller SMHI:s nederbördsprognos.
                        </p>

                        <h3 className="ai-chat__suggestions-title">Förslag på frågor</h3>
                        <ul className="ai-chat__suggestions">
                            {suggestions.map((suggestion) => (
                                <li key={suggestion}>
                                    <button type="button" className="ai-chat__suggestion" onClick={() => ask(suggestion)}>
                                        {suggestion}
                                        <ChevronRightIcon aria-hidden="true" />
                                    </button>
                                </li>
                            ))}
                        </ul>
                    </section>
                ) : (
                    <>
                        <h2 className="visually-hidden">Konversation</h2>
                        {/* role="log" announces new answers politely to screen readers. */}
                        <ol className="ai-chat__messages" role="log">
                            {messages.map((message) => (
                                <li key={message.id} className={`ai-chat__message ai-chat__message--${message.from}`}>
                                    <span className="ai-chat__sender">
                                        {message.from === 'user' ? 'Du' : 'AI-förslag – kontrollera innan du agerar'}
                                    </span>
                                    <p className="ai-chat__bubble">{message.text}</p>
                                    {message.reportIds.length > 0 && (
                                        <ReportSources reportIds={message.reportIds} />
                                    )}
                                </li>
                            ))}
                        </ol>
                    </>
                )}

                {waiting && (
                    <p className="ai-chat__waiting" role="status">
                        <Spinner decorative />
                        AI:n svarar…
                    </p>
                )}

                {error && pending && <ErrorBanner message={error} onRetry={() => send(pending)} />}

                <div ref={endRef} className="ai-chat__end" />

                <form className="ai-chat__form" onSubmit={onSubmit}>
                    <label htmlFor={inputId} className="visually-hidden">
                        Din fråga
                    </label>
                    <input
                        id={inputId}
                        className="text-field__input ai-chat__input"
                        type="text"
                        value={draft}
                        onChange={(event) => setDraft(event.target.value)}
                        placeholder="Skriv en fråga…"
                        maxLength={500}
                        autoComplete="off"
                        enterKeyHint="send"
                    />
                    <button
                        type="submit"
                        className="button button--primary ai-chat__send"
                        aria-label="Skicka fråga"
                        disabled={waiting || !draft.trim()}
                        aria-busy={waiting || undefined}
                    >
                        {waiting ? <Spinner decorative /> : <SendIcon />}
                    </button>
                </form>
            </div>
        </>
    )
}

function ReportSources({ reportIds }: { reportIds: Id[] }) {
    const [open, setOpen] = useState(false)

    return (
        <details className="ai-chat__sources" onToggle={(event) => {
            if (event.target === event.currentTarget) setOpen(event.currentTarget.open)
        }}>
            <summary>Rapporter i underlaget ({reportIds.length})</summary>
            {open && (
                <ul>
                    {reportIds.map((id) => <li key={id}><ReportSource reportId={id} /></li>)}
                </ul>
            )}
        </details>
    )
}

function ReportSource({ reportId }: { reportId: Id }) {
    const [open, setOpen] = useState(false)

    return (
        <details onToggle={(event) => setOpen(event.currentTarget.open)}>
            <summary>Rapport {reportId}</summary>
            {open && <ReportDetails reportId={reportId} />}
        </details>
    )
}

export default AiChatPage
