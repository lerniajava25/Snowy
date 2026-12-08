import { InfoIcon, MapPinIcon } from '../icons'
import type { Priority } from './measuringPlaces'

type MapLegendProps = {
    // AGENT and ADMIN also see the count badge for recent reports.
    showRecentCount: boolean
    recentHours: number
}

const PRIORITY_ROWS: { priority: Priority; text: string }[] = [
    { priority: 'HIGH', text: 'Mätplats, hög prioritet' },
    { priority: 'MEDIUM', text: 'Mätplats, medel prioritet' },
    { priority: 'LOW', text: 'Mätplats, låg prioritet' },
    { priority: 'NONE', text: 'Mätplats, ingen prioritet' },
]

// Example count in the legend's badge row.
const EXAMPLE_COUNT = 2

function PlaceSymbol({ priority, count }: { priority: Priority; count?: number }) {
    return (
        <span className={`map-legend__symbol map-pin--place map-pin--priority-${priority.toLowerCase()}`} aria-hidden="true">
            <span className="map-pin__symbol">
                <MapPinIcon width={20} height={20} strokeWidth={2.25} />
                {count !== undefined && <span className="map-pin__count">{count}</span>}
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
                {PRIORITY_ROWS.map(({ priority, text }) => (
                    <li key={priority}>
                        <PlaceSymbol priority={priority} />
                        {text}
                    </li>
                ))}
                {showRecentCount && (
                    <li>
                        <PlaceSymbol priority="LOW" count={EXAMPLE_COUNT} />
                        Antal mätningar senaste {recentHours} timmarna
                    </li>
                )}
                <li>
                    <span className="map-legend__symbol map-pin--report" aria-hidden="true">
                        <span className="map-pin__symbol" />
                    </span>
                    Rapport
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
