import { useId } from 'react'
import { Link, Navigate, useSearchParams } from 'react-router-dom'
import { AreaRequestRow } from '../components/map/AreaSheet'
import type { Area } from '../components/map/areas'
import { areaRegion, findArea, findAreaById } from '../components/map/geo'
import ReportDayList, { ReportRowSkeleton } from '../components/report/ReportDayList'
import EmptyState from '../components/ui/EmptyState'
import ErrorBanner from '../components/ui/ErrorBanner'
import PageHeader from '../components/ui/PageHeader'
import { reportTitle } from '../components/report/reportTitle'
import { useMeasurementRequests } from '../hooks/useMeasurementRequests'
import { useRegionReports } from '../hooks/useRegionReports'
import '../components/map/sheets.css'
import './RegionReportsPage.css'

// /rapporter with the map's "Visa alla mätningar": ?omrade=<area id>. Without it the address belonged to the old
// list of sent measurements, which is now Klara on the Uppdrag board.
function RegionReportsPage() {
    const [searchParams] = useSearchParams()
    const area = findAreaById(searchParams.get('omrade'))

    if (area) return <RegionReports area={area} />

    const scope = searchParams.get('visa') === 'alla' ? 'visa=alla&' : ''
    return <Navigate to={`/forfragningar?${scope}status=klara`} replace />
}

// The district's open requests, newest first, and every report in it, grouped by day, newest first.
function RegionReports({ area }: { area: Area }) {
    const { name } = area
    const { reports, status, error, retry } = useRegionReports(areaRegion(area))
    const requestsHeadingId = useId()
    const requestsState = useMeasurementRequests()
    const openRequests = (requestsState.requests ?? [])
        .filter((request) => request.status === 'PENDING' || request.status === 'IN_PROGRESS')
        .filter((request) => findArea(request)?.id === area.id)
        .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
    const hasRequests = openRequests.length > 0

    return (
        <>
            <PageHeader title={name} />
            <div className="page region-reports">
                {requestsState.error && (
                    <ErrorBanner
                        message={requestsState.error}
                        onRetry={requestsState.retry}
                        retrying={requestsState.loading}
                    />
                )}

                {/* Hidden when the district has no open requests. */}
                {hasRequests && (
                    <section className="region-reports__requests" aria-labelledby={requestsHeadingId}>
                        <h2 id={requestsHeadingId} className="sheet__section-title">
                            Öppna uppdrag
                        </h2>
                        <ul className="sheet__rows">
                            {openRequests.map((request) => (
                                <AreaRequestRow key={request.id} request={request} />
                            ))}
                        </ul>
                    </section>
                )}

                {/* Only visible when it is needed to tell the two lists apart. */}
                <h2 className={hasRequests ? 'sheet__section-title' : 'visually-hidden'}>Mätningar från {name}</h2>

                {error && <ErrorBanner message={error} onRetry={retry} retrying={status === 'loading'} />}

                {reports === null && !error && (
                    <div className="region-reports__skeleton" role="status">
                        <span className="visually-hidden">Hämtar mätningar…</span>
                        <ReportRowSkeleton />
                        <ReportRowSkeleton />
                        <ReportRowSkeleton />
                    </div>
                )}

                {reports?.length === 0 && (
                    <EmptyState
                        title="Inga mätningar här ännu"
                        text={`Det finns inga mätningar från ${name}. Tryck på Ny mätning för att skapa en.`}
                        action={
                            <Link to="/rapport/ny" className="button button--primary">
                                Ny mätning
                            </Link>
                        }
                    />
                )}

                {reports && reports.length > 0 && <ReportDayList reports={reports} titleOf={reportTitle} />}
            </div>
        </>
    )
}

export default RegionReportsPage
