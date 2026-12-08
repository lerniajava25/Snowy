import { InfoIcon, MapPinIcon } from '../icons'
import type { PlaceBadge } from './mapSetup'

type MapLegendProps = {
    // USER sees priorities; AGENT and ADMIN see which places were measured recently.
    mode: 'priority' | 'recent'
    recentHours: number
}

function PlaceSymbol({ badge }: { badge: PlaceBadge }) {
    return (
        <span className={`map-legend__symbol map-pin--place map-pin--badge-${badge}`} aria-hidden="true">
            <span className="map-pin__symbol">
                <MapPinIcon width={20} height={20} strokeWidth={2.25} />
            </span>
        </span>
    )
}

// Explains the pin symbols. A native <details>, so it opens with keyboard and screen readers without extra code.
function MapLegend({ mode, recentHours }: MapLegendProps) {
    const places: { badge: PlaceBadge; text: string }[] =
        mode === 'priority'
            ? [
                  { badge: 'high', text: 'Mätplats, hög prioritet' },
                  { badge: 'medium', text: 'Mätplats, medel prioritet' },
                  { badge: 'none', text: 'Mätplats, låg prioritet' },
              ]
            : [
                  { badge: 'recent', text: `Mätplats, mätt senaste ${recentHours} timmarna` },
                  { badge: 'none', text: 'Mätplats' },
              ]

    return (
        <details className="map-legend">
            <summary className="map-legend__toggle">
                <InfoIcon />
                <span className="visually-hidden">Teckenförklaring</span>
            </summary>
            <ul className="map-legend__list">
                {places.map(({ badge, text }) => (
                    <li key={badge}>
                        <PlaceSymbol badge={badge} />
                        {text}
                    </li>
                ))}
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
