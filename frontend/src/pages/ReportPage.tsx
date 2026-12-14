import { useParams } from 'react-router-dom'
import ReportDetails from '../components/report/ReportDetails'
import ErrorBanner from '../components/ui/ErrorBanner'
import PageHeader from '../components/ui/PageHeader'
import { isSafeIntegerAtLeast } from '../services/api'

function ReportPage() {
    const { id } = useParams()
    const reportId = Number(id)

    return (
        <>
            <PageHeader title="Rapport" />
            <div className="page">
                {id && /^\d+$/.test(id) && isSafeIntegerAtLeast(reportId, 1) ? (
                    <ReportDetails key={reportId} reportId={reportId} />
                ) : (
                    <ErrorBanner message="Rapporten kunde inte hittas." />
                )}
            </div>
        </>
    )
}

export default ReportPage
