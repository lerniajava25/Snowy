import { Link, useSearchParams } from 'react-router-dom'
import { areaRegion, findAreaById } from '../components/map/geo'
import { findPlaceById, placeNear, placeRegion } from '../components/map/measuringPlaces'
import NewMeasurementButton from '../components/NewMeasurementButton'
import ReportDayList, { ReportRowSkeleton } from '../components/report/ReportDayList'
import EmptyState from '../components/ui/EmptyState'
import ErrorBanner from '../components/ui/ErrorBanner'
import PageHeader from '../components/ui/PageHeader'
import { useRegionReports } from '../hooks/useRegionReports'
import type { ReportResponse } from '../types/api'
import './MyReportsPage.css'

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

    return (
        <>
            <PageHeader title="Mina rapporter" />
            <div className="page">
                <EmptyState
                    title="Inga rapporter ännu"
                    text="Dina rapporter visas här. Tryck på Ny mätning för att skapa en."
                />
            </div>
            <NewMeasurementButton />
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
