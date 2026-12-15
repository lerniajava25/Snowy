import { useEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { hasRole } from '../auth/roles'
import { getCurrentUser, subscribeToSession } from '../auth/session'
import emptyBoxIllustration from '../assets/illustrations/empty-box.png'
import { CheckIcon, PlusIcon } from '../components/icons'
import { ReportRowSkeleton } from '../components/report/ReportDayList'
import BoardPanel, { CountPill } from '../components/requests/BoardPanel'
import MeasurementCard from '../components/requests/MeasurementCard'
import RequestCard, { RequestCardSkeleton } from '../components/requests/RequestCard'
import { boardStatusLabels, canPerform, isMine, type BoardStatus } from '../components/requests/requestInfo'
import Button from '../components/ui/Button'
import ConfirmDialog from '../components/ui/ConfirmDialog'
import EmptyState from '../components/ui/EmptyState'
import ErrorBanner from '../components/ui/ErrorBanner'
import Notice from '../components/ui/Notice'
import PageHeader from '../components/ui/PageHeader'
import { useIsWide } from '../hooks/useIsWide'
import { useMeasurementRequests } from '../hooks/useMeasurementRequests'
import { usePeople } from '../hooks/usePeople'
import { useReportList, type ReportListFilter } from '../hooks/useReportList'
import { useRequestActions, type RequestAction } from '../hooks/useRequestActions'
import type { CurrentUserResponse, Id, MeasurementRequestResponse, RecipientResponse } from '../types/api'
import '../components/requests/requests.css'

// Set by ReportPage after the server has confirmed the delete.
export type BoardLocationState = { notice?: 'deleted' } | null

type Scope = 'mina' | 'alla'
type View = { scope: Scope; status: BoardStatus }

const STATUSES: BoardStatus[] = ['vantar', 'pagar', 'klara']
const SCOPES: { id: Scope; label: string }[] = [
    { id: 'mina', label: 'Mina' },
    { id: 'alla', label: 'Alla' },
]

// Both choices are kept in the URL, so going back from a card keeps them. Without them, a USER in the middle of a
// request starts with it, and everyone else with what is waiting.
function viewFrom(params: URLSearchParams, hasOwnTask: boolean): View {
    const status = STATUSES.find((candidate) => candidate === params.get('status'))
    const scope = SCOPES.find(({ id }) => id === params.get('visa'))?.id
    if (!status && !scope) return hasOwnTask ? { scope: 'mina', status: 'pagar' } : { scope: 'alla', status: 'vantar' }
    // Klara starts with the user's own measurements, as "Rapporter" did.
    return { status: status ?? 'vantar', scope: scope ?? (status === 'klara' ? 'mina' : 'alla') }
}

// /forfragningar, "Uppdrag" in the app: requests that wait, requests in progress and sent measurements.
// One status at a time on a phone, three columns on a wide screen. What each user gets is decided by the backend;
// the choices here only narrow it down.
function RequestsPage() {
    const me = useSyncExternalStore(subscribeToSession, getCurrentUser)
    const isCoordinator = hasRole(me?.role ?? null, 'AGENT')
    const isWide = useIsWide()
    const location = useLocation()
    const navigate = useNavigate()
    const [searchParams, setSearchParams] = useSearchParams()
    const { requests, loading, error, retry } = useMeasurementRequests()
    const people = usePeople(isCoordinator)

    const hasOwnTask = !isCoordinator && (requests ?? []).some((request) => canPerform(request, me))
    const view = viewFrom(searchParams, hasOwnTask)
    // A USER has no Mina/Alla choice: Väntar holds every open request, since anyone can take one, and the rest only
    // their own.
    const scopeFor = (status: BoardStatus): Scope =>
        isCoordinator ? view.scope : status === 'vantar' ? 'alla' : 'mina'
    // A USER only ever gets their own reports, so both choices are the same list for them.
    const showsAllReports = isCoordinator && view.scope === 'alla'
    const reportFilter: ReportListFilter | null = !me
        ? null
        : showsAllReports
          ? { kind: 'all' }
          : { kind: 'mine', userId: me.id }
    const reports = useReportList(reportFilter)

    const deleted = (location.state as BoardLocationState)?.notice === 'deleted'
    const actions = useRequestActions(deleted ? 'Mätningen är borttagen.' : null)
    const [cancelling, setCancelling] = useState<Id | null>(null)
    const boardRef = useRef<HTMLDivElement>(null)
    const errorRef = useRef<HTMLDivElement>(null)
    const mountedRef = useRef(false)

    useEffect(() => {
        mountedRef.current = true
        return () => {
            mountedRef.current = false
        }
    }, [])

    // The notice is shown once: coming back to this page later must not show it again.
    useEffect(() => {
        if (deleted) navigate(location.pathname + location.search, { replace: true, state: null })
    }, [deleted, navigate, location.pathname, location.search])

    useEffect(() => {
        if (actions.error) errorRef.current?.focus()
    }, [actions.error])

    function show(next: Partial<View>) {
        const { scope, status } = { ...view, ...next }
        actions.clearMessages()
        setSearchParams(isCoordinator ? { visa: scope, status } : { status }, { replace: true })
    }

    function focusInBoard(selector: string) {
        requestAnimationFrame(() => boardRef.current?.querySelector<HTMLElement>(selector)?.focus())
    }

    async function run(action: RequestAction, id: Id) {
        const { done } = await actions.run(action, id)
        // Someone who has left the board is not pulled back to it.
        if (!done || !mountedRef.current) return
        // The tapped button is gone with its card. Accepting leads on to the measurement.
        if (action === 'accept') {
            if (!isWide) {
                setSearchParams(isCoordinator ? { visa: 'mina', status: 'pagar' } : { status: 'pagar' }, { replace: true })
            }
            focusInBoard(`[data-perform="${id}"]`)
        } else {
            focusInBoard('[data-panel]')
        }
    }

    const shownIn = (status: BoardStatus) =>
        requests?.filter((request) => scopeFor(status) === 'alla' || isMine(request, me)) ?? null
    const waiting = shownIn('vantar')?.filter(({ status }) => status === 'PENDING') ?? null
    const ongoing = shownIn('pagar')?.filter(({ status }) => status === 'IN_PROGRESS') ?? null
    const counts: Record<BoardStatus, number | null> = {
        vantar: waiting?.length ?? null,
        pagar: ongoing?.length ?? null,
        klara: reports.total,
    }

    function panel(status: BoardStatus) {
        const count = counts[status]
        const hint = isWide ? undefined : hintFor({ scope: scopeFor(status), status }, isCoordinator)
        const emptyTexts = emptyTextsFor({ scope: scopeFor(status), status }, isCoordinator)

        if (status === 'klara') {
            return (
                <BoardPanel key={status} status={status} count={count} hint={hint}>
                    <SentMeasurements
                        list={reports}
                        requests={requests ?? []}
                        me={me}
                        people={people}
                        showAuthor={showsAllReports}
                        emptyTexts={emptyTexts}
                    />
                </BoardPanel>
            )
        }
        return (
            <BoardPanel key={status} status={status} count={count} hint={hint}>
                <RequestCards
                    requests={status === 'vantar' ? waiting : ongoing}
                    failed={error !== null}
                    me={me}
                    people={people}
                    running={actions.running}
                    onAccept={(id) => void run('accept', id)}
                    onCancel={setCancelling}
                    emptyTexts={emptyTexts}
                />
            </BoardPanel>
        )
    }

    const newRequestLink = (className: string) => (
        <Link to="/forfragningar/ny" className={className}>
            <PlusIcon />
            Ny förfrågan
        </Link>
    )

    return (
        <>
            <PageHeader title="Uppdrag" showBack={false} />
            <div ref={boardRef} className={`page board-page${isCoordinator ? ' board-page--with-fab' : ''}`}>
                {isCoordinator && (
                    <div className="board-page__top">
                        <div className="segmented" role="group" aria-label="Visa">
                            {SCOPES.map(({ id, label }) => (
                                <button
                                    key={id}
                                    type="button"
                                    className="segmented__option"
                                    aria-pressed={view.scope === id}
                                    onClick={() => show({ scope: id })}
                                >
                                    {label}
                                </button>
                            ))}
                        </div>
                        {isWide && newRequestLink('button button--primary button--small')}
                    </div>
                )}

                {!isWide && <StatusTabs selected={view.status} counts={counts} onSelect={(status) => show({ status })} />}

                {actions.notice && <Notice>{actions.notice}</Notice>}
                {actions.error && (
                    <ErrorBanner
                        ref={errorRef}
                        title={actions.error.title}
                        message={actions.error.text}
                        onRetry={
                            actions.error.retry &&
                            (() => {
                                const { action, id } = actions.error!.retry!
                                void run(action, id)
                            })
                        }
                    />
                )}
                {/* A failed refresh keeps the cards that are already shown. */}
                {error && (
                    <ErrorBanner title="Uppdragen kunde inte hämtas" message={error} onRetry={retry} retrying={loading} />
                )}

                {isWide ? (
                    <div className="board">{STATUSES.map(panel)}</div>
                ) : (
                    <div role="tabpanel" id="board-tabpanel" aria-labelledby={`board-tab-${view.status}`}>
                        {panel(view.status)}
                    </div>
                )}

                {/* A quiet link, so the request cards stay the page's main actions. */}
                <Link to="/rapport/ny" className="board-page__new-measurement">
                    Ny mätning utan uppdrag
                </Link>
            </div>
            {isCoordinator && !isWide && newRequestLink('board-fab')}

            <ConfirmDialog
                open={cancelling !== null}
                title="Avbryta förfrågan?"
                message="Ingen kan utföra mätningen efter det. Det går inte att ångra."
                confirmLabel="Avbryt förfrågan"
                cancelLabel="Behåll förfrågan"
                confirmVariant="danger"
                onConfirm={() => {
                    if (cancelling !== null) void run('cancel', cancelling)
                    setCancelling(null)
                }}
                onCancel={() => {
                    focusInBoard(`[data-card-menu="${cancelling}"]`)
                    setCancelling(null)
                }}
            />
        </>
    )
}

function hintFor({ scope, status }: View, isCoordinator: boolean): string | undefined {
    if (status === 'vantar') return scope === 'alla' ? 'Öppna uppdrag som vem som helst kan ta.' : undefined
    if (status === 'klara') {
        return isCoordinator && scope === 'alla'
            ? 'Alla skickade mätningar, med och utan uppdrag.'
            : 'Dina skickade mätningar, med och utan uppdrag.'
    }
    // "Mina" also holds requests an AGENT or ADMIN created and someone else took.
    return isCoordinator ? undefined : 'Uppdrag du har tagit och inte skickat än.'
}

type EmptyTexts = { title: string; text: string }

function emptyTextsFor({ scope, status }: View, isCoordinator: boolean): EmptyTexts {
    if (status === 'vantar') {
        if (isCoordinator) return { title: 'Inga uppdrag väntar', text: 'Välj Ny förfrågan för att be om en mätning.' }
        return {
            title: 'Inga uppdrag väntar',
            text: 'När arbetsledningen ber om en mätning dyker den upp här. Du kan alltid göra en mätning på egen hand.',
        }
    }
    if (status === 'pagar') {
        return {
            title: 'Inga pågående uppdrag',
            text:
                isCoordinator && scope === 'alla'
                    ? 'Uppdrag som någon tar visas här tills mätningen är skickad.'
                    : 'Uppdrag som du tar visas här tills mätningen är skickad.',
        }
    }
    return {
        title: 'Inga mätningar än',
        text:
            isCoordinator && scope === 'alla'
                ? 'Mätningar från alla i organisationen visas här när de skickas.'
                : 'När du skickar en mätning hamnar den här, så att du kan se och rätta den.',
    }
}

type StatusTabsProps = {
    selected: BoardStatus
    counts: Record<BoardStatus, number | null>
    onSelect: (status: BoardStatus) => void
}

// Tabs as in the ARIA pattern: only the selected one is in the tab order, the arrow keys move between them.
function StatusTabs({ selected, counts, onSelect }: StatusTabsProps) {
    const tabRefs = useRef(new Map<BoardStatus, HTMLButtonElement>())

    function handleKeyDown(event: KeyboardEvent) {
        const steps: Record<string, number> = { ArrowRight: 1, ArrowLeft: -1 }
        const step = steps[event.key]
        if (!step) return
        event.preventDefault()
        const next = STATUSES[(STATUSES.indexOf(selected) + step + STATUSES.length) % STATUSES.length]
        onSelect(next)
        tabRefs.current.get(next)?.focus()
    }

    return (
        <div className="report-tabs" role="tablist" aria-label="Status" onKeyDown={handleKeyDown}>
            {STATUSES.map((status) => (
                <button
                    key={status}
                    ref={(element) => {
                        if (element) tabRefs.current.set(status, element)
                    }}
                    type="button"
                    role="tab"
                    id={`board-tab-${status}`}
                    className="report-tabs__tab"
                    aria-selected={selected === status}
                    aria-controls="board-tabpanel"
                    tabIndex={selected === status ? 0 : -1}
                    onClick={() => onSelect(status)}
                >
                    {boardStatusLabels[status]}
                    <CountPill count={counts[status]} />
                </button>
            ))}
        </div>
    )
}

type RequestCardsProps = {
    // null until the first load has finished.
    requests: MeasurementRequestResponse[] | null
    failed: boolean
    me: CurrentUserResponse | null
    people: RecipientResponse[] | null
    running: ReturnType<typeof useRequestActions>['running']
    onAccept: (id: Id) => void
    onCancel: (id: Id) => void
    emptyTexts: EmptyTexts
}

// The cards under Väntar or Pågår.
function RequestCards({ requests, failed, me, people, running, onAccept, onCancel, emptyTexts }: RequestCardsProps) {
    if (requests === null) {
        // After a failed first load the message above the board has the retry.
        if (failed) return null
        return (
            <div className="request-list" role="status">
                <span className="visually-hidden">Hämtar uppdrag…</span>
                <RequestCardSkeleton />
                <RequestCardSkeleton />
                <RequestCardSkeleton />
            </div>
        )
    }
    if (requests.length === 0) return <EmptyState icon={<CheckIcon />} {...emptyTexts} />

    return (
        <ul className="request-list">
            {requests.map((request) => (
                <RequestCard
                    key={request.id}
                    request={request}
                    me={me}
                    people={people}
                    running={running?.id === request.id ? running.action : null}
                    busy={running !== null}
                    onAccept={() => onAccept(request.id)}
                    onCancel={() => onCancel(request.id)}
                />
            ))}
        </ul>
    )
}

type SentMeasurementsProps = {
    list: ReturnType<typeof useReportList>
    // For the "Från uppdrag" tag: the list that is already loaded, never an extra call.
    requests: MeasurementRequestResponse[]
    me: CurrentUserResponse | null
    people: RecipientResponse[] | null
    showAuthor: boolean
    emptyTexts: EmptyTexts
}

// Klara holds every sent measurement, not only those that answered a request.
function SentMeasurements({ list, requests, me, people, showAuthor, emptyTexts }: SentMeasurementsProps) {
    const { reports, error, loading, retry, hasMore, loadMore } = list
    const fromRequests = new Set(requests.map((request) => request.resultReportId))

    function authorOf(userId: Id): string | undefined {
        if (!showAuthor) return undefined
        if (userId === me?.id) return 'Du'
        const person = people?.find((candidate) => candidate.id === userId)
        return person && `${person.firstName} ${Array.from(person.lastName)[0]}.`
    }

    return (
        <>
            {reports === null && !error && (
                <div className="request-list" role="status">
                    <span className="visually-hidden">Hämtar mätningar…</span>
                    <ReportRowSkeleton />
                    <ReportRowSkeleton />
                    <ReportRowSkeleton />
                </div>
            )}
            {reports?.length === 0 && <EmptyState illustration={emptyBoxIllustration} {...emptyTexts} />}
            {reports && reports.length > 0 && (
                <ul className="request-list">
                    {reports.map((report) => (
                        <MeasurementCard
                            key={report.id}
                            report={report}
                            author={authorOf(report.userId)}
                            fromRequest={fromRequests.has(report.id)}
                        />
                    ))}
                </ul>
            )}
            {/* Loading more keeps the cards above; a failed page shows its error here, with retry. */}
            {error && <ErrorBanner message={error} onRetry={retry} retrying={loading} />}
            {hasMore && !error && (
                <Button variant="secondary" className="button--small board-panel__more" onClick={loadMore} loading={loading}>
                    Visa fler
                </Button>
            )}
        </>
    )
}

export default RequestsPage
