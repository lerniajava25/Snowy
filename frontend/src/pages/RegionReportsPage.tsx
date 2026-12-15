import { Link, Navigate, useSearchParams } from 'react-router-dom'
import type { Area } from '../components/map/areas'
import { areaRegion, findAreaById } from '../components/map/geo'
import ReportDayList, { ReportRowSkeleton } from '../components/report/ReportDayList'
import EmptyState from '../components/ui/EmptyState'
import ErrorBanner from '../components/ui/ErrorBanner'
import PageHeader from '../components/ui/PageHeader'
import { reportTitle } from '../components/report/reportTitle'
import { useRegionReports } from '../hooks/useRegionReports'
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

// Every report in a district, grouped by day, newest first.
function RegionReports({ area }: { area: Area }) {
    const { name } = area
    const { reports, status, error, retry } = useRegionReports(areaRegion(area))

    return (
        <>
            <PageHeader title={name} />
            <div className="page region-reports">
                <h2 className="visually-hidden">Mätningar från {name}</h2>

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
