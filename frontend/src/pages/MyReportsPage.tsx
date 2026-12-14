import { useEffect, useState, useSyncExternalStore } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { hasRole } from '../auth/roles'
import { getCurrentUser, subscribeToSession } from '../auth/session'
import emptyBoxIllustration from '../assets/illustrations/empty-box.png'
import { CameraIcon, ChevronRightIcon, ClipboardIcon, ProfileIcon, UsersIcon } from '../components/icons'
import { areaRegion, findAreaById } from '../components/map/geo'
import { findPlaceById, placeNear, placeRegion } from '../components/map/measuringPlaces'
import NewMeasurementButton from '../components/NewMeasurementButton'
import ReportDayList, { ReportRowSkeleton } from '../components/report/ReportDayList'
import { reportTitle } from '../components/report/reportTitle'
import Button from '../components/ui/Button'
import EmptyState from '../components/ui/EmptyState'
import ErrorBanner from '../components/ui/ErrorBanner'
import Notice from '../components/ui/Notice'
import PageHeader from '../components/ui/PageHeader'
import { useRegionReports } from '../hooks/useRegionReports'
import { type ReportListFilter, useReportList } from '../hooks/useReportList'
import type { ReportResponse } from '../types/api'
import './MyReportsPage.css'

// Set by ReportPage after the server has confirmed the delete.
export type ReportsLocationState = { notice?: 'deleted' } | null

// /rapporter, or filtered from the map's "Visa alla": ?omrade=<area id> or ?matplats=<place id>.
function MyReportsPage() {
    const [searchParams] = useSearchParams()
    const place = findPlaceById(searchParams.get('matplats'))
    const area = place ? undefined : findAreaById(searchParams.get('omrade'))

    if (place) {
        return <RegionReports name={place.name} region={placeRegion(place)} titleOf={() => place.name} />
    }
    if (area) {
        return (
            <RegionReports
                name={area.name}
                region={areaRegion(area)}
                titleOf={(report) => placeNear(report)?.name ?? area.name}
            />
        )
    }

    return <ReportsOverview />
}

type Tab = 'mina' | 'alla'

const tabs: { id: Tab; label: string; icon: typeof ProfileIcon }[] = [
    { id: 'mina', label: 'Mina rapporter', icon: ProfileIcon },
    { id: 'alla', label: 'Alla rapporter', icon: UsersIcon },
]

// /rapporter: the user's own reports. AGENT and ADMIN can switch to every report in the organization;
// the tab is kept in the URL (?visa=alla) so going back from a report keeps it. Hiding the tabs is not
// security: the backend decides which reports anyone can see.
function ReportsOverview() {
    const [searchParams] = useSearchParams()
    const location = useLocation()
    const navigate = useNavigate()
    const [deleted] = useState(() => (location.state as ReportsLocationState)?.notice === 'deleted')
    const user = useSyncExternalStore(subscribeToSession, getCurrentUser)
    const isCoordinator = hasRole(user?.role ?? null, 'AGENT')
    const tab: Tab = isCoordinator && searchParams.get('visa') === 'alla' ? 'alla' : 'mina'
    const filter: ReportListFilter | null = !user ? null : tab === 'alla' ? { kind: 'all' } : { kind: 'mine', userId: user.id }
    const { reports, loading, error, retry, hasMore, loadMore } = useReportList(filter)
    // The empty state has its own "Ny rapport" button, so the fixed one is hidden to avoid two of them.
    const noOwnReports = tab === 'mina' && reports?.length === 0

    // Under "Ny rapport", wherever that is.
    const newRequestLink = isCoordinator && (
        <Link to="/forfragningar/ny" className="button button--secondary">
            Ny mätförfrågan
        </Link>
    )

    // The notice is shown once: going back to this page later must not show it again.
    useEffect(() => {
        if (deleted) navigate(location.pathname, { replace: true, state: null })
    }, [deleted, navigate, location.pathname])

    return (
        <>
            <PageHeader title="Rapporter" showBack={false} />
            <div className={`page reports-overview${noOwnReports ? '' : ' reports-overview--with-fab'}${isCoordinator && !noOwnReports ? ' reports-overview--two-buttons' : ''}`}>
                {deleted && <Notice>Rapporten är borttagen.</Notice>}

                <Link to="/forfragningar" className="reports-overview__requests card-list__item">
                    <ClipboardIcon />
                    <span className="card-list__label">Mätförfrågningar</span>
                    <ChevronRightIcon />
                </Link>

                {/* AGENT and ADMIN have the tabs, which say the same. */}
                {!isCoordinator && !noOwnReports && <p className="page__text">Dina skickade rapporter.</p>}

                {isCoordinator && (
                    <nav className="report-tabs" aria-label="Visa rapporter">
                        {tabs.map(({ id, label, icon: Icon }) => (
                            <Link
                                key={id}
                                to={id === 'alla' ? '/rapporter?visa=alla' : '/rapporter'}
                                replace
                                className="report-tabs__tab"
                                aria-current={tab === id ? 'page' : undefined}
                            >
                                <Icon />
                                {label}
                            </Link>
                        ))}
                    </nav>
                )}

                {error && reports === null && <ErrorBanner message={error} onRetry={retry} retrying={loading} />}

                {reports === null && !error && (
                    <div className="region-reports__skeleton" role="status">
                        <span className="visually-hidden">Hämtar rapporter…</span>
                        <ReportRowSkeleton />
                        <ReportRowSkeleton />
                        <ReportRowSkeleton />
                    </div>
                )}

                {reports?.length === 0 &&
                    (tab === 'alla' ? (
                        <EmptyState
                            title="Inga rapporter i organisationen ännu"
                            text="Rapporter från alla i din organisation visas här när de skickas."
                        />
                    ) : (
                        <EmptyState
                            illustration={emptyBoxIllustration}
                            title="Du har inga rapporter än"
                            text="När du skickar en rapport hamnar den här, så att du kan se och rätta den."
                            action={
                                <div className="reports-empty__actions">
                                    <Link to="/rapport/ny" className="button button--primary">
                                        <CameraIcon />
                                        Ny rapport
                                    </Link>
                                    {newRequestLink}
                                </div>
                            }
                        />
                    ))}

                {reports && reports.length > 0 && (
                    <>
                        <h2 className="visually-hidden">{tab === 'alla' ? 'Alla rapporter' : 'Mina rapporter'}</h2>
                        <ReportDayList reports={reports} titleOf={reportTitle} />
                    </>
                )}

                {/* Loading more keeps the rows above; a failed page shows its error here, with retry. */}
                {reports !== null && error && <ErrorBanner message={error} onRetry={retry} retrying={loading} />}
                {reports !== null && hasMore && !error && (
                    <Button variant="secondary" onClick={loadMore} loading={loading}>
                        Visa fler
                    </Button>
                )}
            </div>
            {!noOwnReports && <NewMeasurementButton>{newRequestLink}</NewMeasurementButton>}
        </>
    )
}

type RegionReportsProps = {
    name: string
    region: Parameters<typeof useRegionReports>[0]
    titleOf: (report: ReportResponse) => string
}

// Every report in an area or at a measuring place, grouped by day, newest first.
function RegionReports({ name, region, titleOf }: RegionReportsProps) {
    const { reports, status, error, retry } = useRegionReports(region)

    return (
        <>
            <PageHeader title={name} />
            <div className="page region-reports">
                <h2 className="visually-hidden">Rapporter från {name}</h2>

                {error && <ErrorBanner message={error} onRetry={retry} retrying={status === 'loading'} />}

                {reports === null && !error && (
                    <div className="region-reports__skeleton" role="status">
                        <span className="visually-hidden">Hämtar rapporter…</span>
                        <ReportRowSkeleton />
                        <ReportRowSkeleton />
                        <ReportRowSkeleton />
                    </div>
                )}

                {reports?.length === 0 && (
                    <EmptyState
                        title="Inga rapporter här ännu"
                        text={`Det finns inga rapporter från ${name}. Tryck på Ny rapport för att skapa en.`}
                        action={
                            <Link to="/rapport/ny" className="button button--primary">
                                Ny rapport
                            </Link>
                        }
                    />
                )}

                {reports && reports.length > 0 && <ReportDayList reports={reports} titleOf={titleOf} />}
            </div>
        </>
    )
}

export default MyReportsPage
