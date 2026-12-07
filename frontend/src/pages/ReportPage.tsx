import { useParams } from 'react-router-dom'
import PageHeader from '../components/ui/PageHeader'

function ReportPage() {
    const { id } = useParams()

    return (
        <>
            <PageHeader title="Rapport" />
            <div className="page">
                <p className="page__text">Rapport-ID: {id}</p>
            </div>
        </>
    )
}

export default ReportPage
