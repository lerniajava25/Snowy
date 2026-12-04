import PageHeader from '../components/ui/PageHeader'
import EmptyState from '../components/ui/EmptyState'

function RequestsPage() {
    return (
        <>
            <PageHeader title="Mätförfrågningar" />
            <div className="page">
                <EmptyState
                    title="Inga mätförfrågningar"
                    text="När någon ber dig mäta snödjupet på en plats visas förfrågan här."
                />
            </div>
        </>
    )
}

export default RequestsPage
