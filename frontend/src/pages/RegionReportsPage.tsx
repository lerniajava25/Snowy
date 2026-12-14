import { Link, Navigate, useSearchParams } from 'react-router-dom'
import { areaRegion, findAreaById } from '../components/map/geo'
import { findPlaceById, placeNear, placeRegion } from '../components/map/measuringPlaces'
import ReportDayList, { ReportRowSkeleton } from '../components/report/ReportDayList'
import EmptyState from '../components/ui/EmptyState'
import ErrorBanner from '../components/ui/ErrorBanner'
import PageHeader from '../components/ui/PageHeader'
import { useRegionReports } from '../hooks/useRegionReports'
import type { ReportResponse } from '../types/api'
import './RegionReportsPage.css'

// /rapporter with the map's "Visa alla": ?omrade=<area id> or ?matplats=<place id>. Without them the address
// belonged to the old list of sent measurements, which is now Klara on the Uppdrag board.
function RegionReportsPage() {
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

    const scope = searchParams.get('visa') === 'alla' ? 'visa=alla&' : ''
    return <Navigate to={`/forfragningar?${scope}status=klara`} replace />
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

                {reports && reports.length > 0 && <ReportDayList reports={reports} titleOf={titleOf} />}
            </div>
        </>
    )
}

export default RegionReportsPage
