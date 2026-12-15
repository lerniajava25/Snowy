import ErrorBanner from '../ui/ErrorBanner'

// Shown when the browser denies location access: why it is needed and how to turn it on (was "Plats behövs").
const LOCATION_DENIED_MESSAGE =
    'Snowy använder din position för att visa var du är och koppla mätningen till rätt plats. ' +
    'Tryck på ikonen bredvid adressfältet, välj Behörigheter och tillåt Plats. Tryck sedan på Försök igen. ' +
    'Kartan visar en standardposition så länge.'
// Shown when the position cannot be fetched for other reasons than a denied permission.
const LOCATION_UNAVAILABLE_MESSAGE =
    'Snowy behöver din plats för att visa var du är, men den kunde inte hämtas. ' +
    'Kontrollera att platstjänster är påslagna på enheten. Plats kräver också en säker anslutning (https). ' +
    'Kartan visar en standardposition så länge.'

type LocationNoticeProps = {
    issue: 'denied' | 'unavailable'
    // The short version, for the collapsed sheet.
    compact: boolean
    retrying: boolean
    // false when the browser has no geolocation, so a retry can never help.
    canRetry: boolean
    onRetry: () => void
}

// Without a position the map still works at the default point. The reason, and for a denied permission
// how to turn it on, is shown inside the sheet, where it cannot cover the search or the sheet's buttons.
// The collapsed sheet gets the compact version (title and retry); opening it shows the full text.
function LocationNotice({ issue, compact, retrying, canRetry, onRetry }: LocationNoticeProps) {
    return issue === 'denied' ? (
        <ErrorBanner
            title="Platsåtkomst är avstängd"
            message={LOCATION_DENIED_MESSAGE}
            role="status"
            onRetry={onRetry}
            retrying={retrying}
            compact={compact}
        />
    ) : (
        <ErrorBanner
            title="Din plats visas inte"
            message={LOCATION_UNAVAILABLE_MESSAGE}
            role="status"
            onRetry={canRetry ? onRetry : undefined}
            retrying={retrying}
            compact={compact}
        />
    )
}

export default LocationNotice
