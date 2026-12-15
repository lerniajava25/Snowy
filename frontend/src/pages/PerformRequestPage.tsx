import { useSyncExternalStore } from 'react'
import { Link, useParams } from 'react-router-dom'
import { getCurrentUser, subscribeToSession } from '../auth/session'
import { PageSkeleton } from '../components/PageLoading'
import ErrorBanner from '../components/ui/ErrorBanner'
import PageHeader from '../components/ui/PageHeader'
import { useGoBack } from '../hooks/useGoBack'
import { useMeasurementRequest } from '../hooks/useMeasurementRequest'
import type { Id } from '../types/api'
import { parseId } from '../utils/id'
import NewReportPage from './NewReportPage'
import './ReportPage.css'

// /forfragningar/:id/utfor: the ordinary report flow, answering a measurement request.
function PerformRequestPage() {
    const { id: idText } = useParams()
    const id = parseId(idText)
    return <PerformRequest key={id} id={id} />
}

function PerformRequest({ id }: { id: Id | null }) {
    const me = useSyncExternalStore(subscribeToSession, getCurrentUser)
    const goBack = useGoBack(id === null ? '/forfragningar' : `/forfragningar/${id}`)
    const { request, unavailable, loadError, loading, reload } = useMeasurementRequest(id)

    // Checked before the user starts measuring. The backend checks again when the report is sent.
    if (request?.status === 'IN_PROGRESS' && request.assignedTo === me?.id) {
        return <NewReportPage measurementRequest={request} />
    }
    if (!request && !unavailable && !loadError) return <PageSkeleton />

    return (
        <>
            <PageHeader title="Utför mätning" onBack={goBack} />
            <div className="page">
                {loadError && !request && !unavailable ? (
                    <ErrorBanner
                        title="Förfrågan kunde inte hämtas"
                        message={loadError}
                        onRetry={reload}
                        retrying={loading}
                    />
                ) : (
                    <div className="report-page__unavailable">
                        <p>
                            {request
                                ? 'Mätningen kan inte utföras. Förfrågan måste pågå och vara tilldelad dig.'
                                : 'Förfrågan finns inte eller är inte tillgänglig'}
                        </p>
                        <Link to={request ? `/forfragningar/${request.id}` : '/forfragningar'} replace>
                            {request ? 'Till förfrågan' : 'Till Mätförfrågningar'}
                        </Link>
                    </div>
                )}
            </div>
        </>
    )
}

export default PerformRequestPage
