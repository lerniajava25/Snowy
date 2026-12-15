import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { hasRole } from '../auth/roles'
import { getCurrentUser, subscribeToSession } from '../auth/session'
import { PlusIcon } from '../components/icons'
import BoardPanel from '../components/requests/BoardPanel'
import {
    emptyTextsFor,
    hintFor,
    SCOPES,
    STATUSES,
    viewFrom,
    type Scope,
    type View,
} from '../components/requests/boardView'
import RequestCards from '../components/requests/RequestCards'
import { canPerform, isMine, type BoardStatus } from '../components/requests/requestInfo'
import SentMeasurements from '../components/requests/SentMeasurements'
import StatusTabs from '../components/requests/StatusTabs'
import ConfirmDialog from '../components/ui/ConfirmDialog'
import ErrorBanner from '../components/ui/ErrorBanner'
import Notice from '../components/ui/Notice'
import PageHeader from '../components/ui/PageHeader'
import { useIsWide } from '../hooks/useIsWide'
import { useMeasurementRequests } from '../hooks/useMeasurementRequests'
import { useReportList, type ReportListFilter } from '../hooks/useReportList'
import { useRequestActions, type RequestAction } from '../hooks/useRequestActions'
import type { Id } from '../types/api'
import '../components/requests/requests.css'

// Set by ReportPage after the server has confirmed the delete.
export type BoardLocationState = { notice?: 'deleted' } | null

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

export default RequestsPage
