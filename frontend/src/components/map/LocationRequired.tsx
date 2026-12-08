import { MapOffIcon, RefreshIcon } from '../icons'
import Button from '../ui/Button'
import './LocationRequired.css'

type LocationRequiredProps = {
    // Retrying shows the map with "Hämtar din position…" until the browser answers.
    onRetry: () => void
}

// "Plats behövs": full screen when the browser denies location access.
function LocationRequired({ onRetry }: LocationRequiredProps) {
    return (
        <div className="location-required">
            <div className="location-required__content">
                <span className="location-required__symbol" aria-hidden="true">
                    <MapOffIcon />
                </span>
                <h1 className="location-required__title">Platsåtkomst behövs</h1>
                <p className="location-required__text">
                    Snowy använder din position för att visa kartan och koppla rapporten till rätt plats. Utan position
                    kan du inte skicka rapporter.
                </p>
                <section className="location-required__steps" aria-labelledby="location-steps-heading">
                    <h2 id="location-steps-heading" className="location-required__steps-title">
                        Så slår du på platsåtkomst
                    </h2>
                    <ol className="location-required__list">
                        <li>Tryck på ikonen bredvid adressfältet i webbläsaren.</li>
                        <li>Välj Behörigheter och tillåt Plats.</li>
                        <li>Kom tillbaka hit och tryck på Försök igen.</li>
                    </ol>
                </section>
            </div>
            <div className="location-required__actions">
                <Button className="sheet__action" onClick={onRetry}>
                    <RefreshIcon />
                    Försök igen
                </Button>
            </div>
        </div>
    )
}

export default LocationRequired
