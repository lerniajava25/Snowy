import emptyBoxIllustration from '../../assets/illustrations/empty-box.png'
import type { useReportList } from '../../hooks/useReportList'
import type { CurrentUserResponse, Id, MeasurementRequestResponse } from '../../types/api'
import { ReportRowSkeleton } from '../report/ReportDayList'
import Button from '../ui/Button'
import EmptyState from '../ui/EmptyState'
import ErrorBanner from '../ui/ErrorBanner'
import type { EmptyTexts } from './boardView'
import MeasurementCard from './MeasurementCard'

type SentMeasurementsProps = {
    list: ReturnType<typeof useReportList>
    // For the "Från uppdrag" tag: the list that is already loaded, never an extra call.
    requests: MeasurementRequestResponse[]
    me: CurrentUserResponse | null
    showAuthor: boolean
    emptyTexts: EmptyTexts
}

// Klara holds every sent measurement, not only those that answered a request.
function SentMeasurements({ list, requests, me, showAuthor, emptyTexts }: SentMeasurementsProps) {
    const { reports, error, loading, retry, hasMore, loadMore } = list
    const fromRequests = new Set(requests.map((request) => request.resultReportId))

    // "Du" on the user's own measurements. The API gives no names of others, so theirs have none.
    function authorOf(userId: Id): string | undefined {
        return showAuthor && userId === me?.id ? 'Du' : undefined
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

export default SentMeasurements
