import NewMeasurementButton from '../components/NewMeasurementButton'
import './MapPage.css'

function MapPage() {
    return (
        <>
            <h1 className="visually-hidden">Karta</h1>
            <div className="page">
                <section className="map-placeholder" aria-label="Karta">
                    <h2>Karta</h2>
                    <p className="page__text">Här visas rapporter på kartan.</p>
                </section>
            </div>
            <NewMeasurementButton />
        </>
    )
}

export default MapPage
