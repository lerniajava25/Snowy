import { ClipboardIcon, InfoIcon } from '../icons'

function RequestSymbol({ inProgress = false }: { inProgress?: boolean }) {
    return (
        <span
            className={`map-legend__symbol map-pin--request${inProgress ? ' map-pin--in-progress' : ''}`}
            aria-hidden="true"
        >
            <span className="map-pin__symbol">
                {/* Moved up like the map pin's clipboard (CLIPBOARD_SVG in mapSetup.ts), so it is centred. */}
                <ClipboardIcon width={18} height={18} viewBox="0 -0.25 24 24" />
            </span>
        </span>
    )
}

// Explains the pin symbols. A native <details>, so it opens with keyboard and screen readers without extra code.
function MapLegend() {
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
