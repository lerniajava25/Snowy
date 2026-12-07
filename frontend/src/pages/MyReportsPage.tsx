import NewMeasurementButton from '../components/NewMeasurementButton'
import EmptyState from '../components/ui/EmptyState'
import PageHeader from '../components/ui/PageHeader'

function MyReportsPage() {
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

export default MyReportsPage
