import { useNavigate } from 'react-router-dom'
import PageHeader from '../components/ui/PageHeader'

function NewReportPage() {
    const navigate = useNavigate()

    return (
        <>
            <PageHeader title="Ny mätning" showBack={false} onClose={() => navigate('/')} closeLabel="Avbryt mätning" />
            <div className="page">
                <p className="page__text">Här tar du en bild, mäter snödjupet och skickar rapporten.</p>
            </div>
        </>
    )
}

export default NewReportPage
