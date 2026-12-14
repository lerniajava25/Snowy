import { InfoIcon, MapPinIcon, RulerIcon } from '../icons'

type MapLegendProps = {
    // AGENT and ADMIN also see the count badge for recent reports.
    showRecentCount: boolean
    recentHours: number
}

// Example count in the legend's badge row.
const EXAMPLE_COUNT = 2

function PlaceSymbol({ count }: { count?: number }) {
    return (
        <span className="map-legend__symbol map-pin--place" aria-hidden="true">
            <span className="map-pin__symbol">
                <MapPinIcon width={16} height={16} strokeWidth={2.5} />
                {count !== undefined && <span className="map-pin__count">{count}</span>}
            </span>
        </span>
    )
}

function RequestSymbol({ inProgress = false }: { inProgress?: boolean }) {
    return (
        <span
            className={`map-legend__symbol map-pin--request${inProgress ? ' map-pin--in-progress' : ''}`}
            aria-hidden="true"
        >
            <span className="map-pin__symbol">
                <RulerIcon width={18} height={18} />
            </span>
        </span>
    )
}

// Explains the pin symbols. A native <details>, so it opens with keyboard and screen readers without extra code.
function MapLegend({ showRecentCount, recentHours }: MapLegendProps) {
    return (
        <details className="map-legend">
            <summary className="map-legend__toggle">
                <InfoIcon />
                <span className="visually-hidden">Teckenförklaring</span>
            </summary>
            <ul className="map-legend__list">
                <li>
                    <RequestSymbol />
                    Uppdrag som väntar
                </li>
                <li>
                    <RequestSymbol inProgress />
                    Uppdrag som pågår
                </li>
                <li>
                    <PlaceSymbol />
                    Mätplats
                </li>
                {showRecentCount && (
                    <li>
                        <PlaceSymbol count={EXAMPLE_COUNT} />
                        Antal mätningar senaste {recentHours} timmarna
                    </li>
                )}
                <li>
                    <span className="map-legend__symbol map-pin--report" aria-hidden="true">
                        <span className="map-pin__symbol" />
                    </span>
                    Mätning
                </li>
                <li>
                    <span className="map-legend__symbol" aria-hidden="true">
                        <span className="user-marker map-legend__user" />
                    </span>
                    Din position
                </li>
            </ul>
        </details>
    )
}

export default MapLegend
