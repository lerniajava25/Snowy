import { useSyncExternalStore } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { hasRole } from '../auth/roles'
import { getCurrentUser, subscribeToSession } from '../auth/session'
import { findArea } from '../components/map/geo'
import RequestStatusBadge from '../components/requests/RequestStatusBadge'
import EmptyState from '../components/ui/EmptyState'
import ErrorBanner from '../components/ui/ErrorBanner'
import PageHeader from '../components/ui/PageHeader'
import SelectField from '../components/ui/SelectField'
import { useGoBack } from '../hooks/useGoBack'
import { useMeasurementRequests } from '../hooks/useMeasurementRequests'
import type { Id, MeasurementRequestResponse, MeasurementRequestStatus } from '../types/api'
import { assignmentTypeLabels, measurementRequestStatusLabels } from '../types/labels'
import { formatRecentTime } from '../utils/format'
import './MyReportsPage.css'
import '../components/requests/requests.css'

type View = {
    id: string
    label: string
    includes: (request: MeasurementRequestResponse, userId: Id) => boolean
    emptyTitle: string
    emptyText: string
}

const isOpen = ({ status }: MeasurementRequestResponse) => status === 'PENDING' || status === 'IN_PROGRESS'

// USER: tabs. The first one is the default.
const USER_VIEWS: View[] = [
    {
        id: 'tillgangliga',
        label: 'Tillgängliga',
        includes: (request) => request.assignmentType === 'BROADCAST' && request.status === 'PENDING',
        emptyTitle: 'Inga tillgängliga förfrågningar',
        emptyText: 'När någon ber alla om en ny mätning visas den här. Den som accepterar först gör mätningen.',
    },
    {
        id: 'mina',
        label: 'Mina',
        includes: (request, userId) => request.assignedTo === userId && isOpen(request),
        emptyTitle: 'Du har inga pågående förfrågningar',
        emptyText: 'Förfrågningar som du har fått eller accepterat visas här tills de är klara.',
    },
    {
        id: 'avslutade',
        label: 'Avslutade',
        includes: (request) => !isOpen(request),
        emptyTitle: 'Inga avslutade förfrågningar',
        emptyText: 'Dina förfrågningar hamnar här när de är klara eller avbrutna.',
    },
]

const STATUSES: MeasurementRequestStatus[] = ['PENDING', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED']

// AGENT and ADMIN: every request in the organization, filtered by status.
const COORDINATOR_VIEWS: View[] = [
    {
        id: 'alla',
        label: 'Alla',
        includes: () => true,
        emptyTitle: 'Inga mätförfrågningar ännu',
        emptyText: 'Öppna en rapport och välj Be om ny mätning för att skapa en.',
    },
    ...STATUSES.map((status) => ({
        id: status.toLowerCase(),
        label: measurementRequestStatusLabels[status],
        includes: (request: MeasurementRequestResponse) => request.status === status,
        emptyTitle: `Inga förfrågningar med status ${measurementRequestStatusLabels[status]}`,
        emptyText: 'Välj en annan status för att se fler förfrågningar.',
    })),
]

// /forfragningar for every role. The backend decides which requests each user gets; the tabs and the filter
// only sort them. The choice is kept in the URL (?visa=), so going back from a request keeps it.
function RequestsPage() {
    const user = useSyncExternalStore(subscribeToSession, getCurrentUser)
    const isCoordinator = hasRole(user?.role ?? null, 'AGENT')
    const [searchParams, setSearchParams] = useSearchParams()
    const { requests, status, error, retry } = useMeasurementRequests()
    const goBack = useGoBack('/rapporter')

    const views = isCoordinator ? COORDINATOR_VIEWS : USER_VIEWS
    const view = views.find((candidate) => candidate.id === searchParams.get('visa')) ?? views[0]
    const shown = user ? requests.filter((request) => view.includes(request, user.id)) : []

    return (
        <>
            <PageHeader title="Mätförfrågningar" onBack={goBack} />
            <div className="page">
                {isCoordinator ? (
                    <SelectField
                        id="request-status"
                        label="Status"
                        value={view.id}
                        onChange={(event) => setSearchParams({ visa: event.target.value }, { replace: true })}
                    >
                        {views.map(({ id, label }) => (
                            <option key={id} value={id}>
                                {label}
                            </option>
                        ))}
                    </SelectField>
                ) : (
                    <nav className="report-tabs request-tabs" aria-label="Visa förfrågningar">
                        {views.map(({ id, label }) => (
                            <Link
                                key={id}
                                to={`/forfragningar?visa=${id}`}
                                replace
                                className="report-tabs__tab"
                                aria-current={view.id === id ? 'page' : undefined}
                            >
                                {label}
                            </Link>
                        ))}
                    </nav>
                )}

                {error && <ErrorBanner message={error} onRetry={retry} retrying={status === 'loading'} />}

                {status === 'loading' && !error && (
                    <div className="request-list" role="status">
                        <span className="visually-hidden">Hämtar förfrågningar…</span>
                        <RequestCardSkeleton />
                        <RequestCardSkeleton />
                        <RequestCardSkeleton />
                    </div>
                )}

                {status === 'loaded' && shown.length === 0 && (
                    <EmptyState title={view.emptyTitle} text={view.emptyText} />
                )}

                {status === 'loaded' && shown.length > 0 && (
                    <ul className="request-list" aria-label={view.label}>
                        {shown.map((request) => (
                            <li key={request.id}>
                                <RequestCard request={request} isMine={request.assignedTo === user?.id} />
                            </li>
                        ))}
                    </ul>
                )}
            </div>
        </>
    )
}

function RequestCard({ request, isMine }: { request: MeasurementRequestResponse; isMine: boolean }) {
    // The district is worked out here from the coordinates; the API knows nothing about districts.
    const details = [
        assignmentTypeLabels[request.assignmentType],
        isMine && 'Tilldelad dig',
        findArea(request)?.name,
    ].filter(Boolean)

    return (
        <Link to={`/forfragningar/${request.id}`} className="request-card">
            <span className="request-card__top">
                <RequestStatusBadge status={request.status} />
                <time className="request-card__time" dateTime={request.createdAt}>
                    {formatRecentTime(request.createdAt)}
                </time>
            </span>
            <span className="request-card__message">{request.message}</span>
            <span className="request-card__meta">{details.join(' · ')}</span>
        </Link>
    )
}

function RequestCardSkeleton() {
    return (
        <div className="request-card request-card--skeleton" aria-hidden="true">
            <span className="skeleton-line skeleton-line--title" style={{ width: 72 }} />
            <span className="skeleton-line" style={{ width: 240 }} />
            <span className="skeleton-line skeleton-line--small" style={{ width: 140 }} />
        </div>
    )
}

export default RequestsPage
