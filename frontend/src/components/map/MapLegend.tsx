import type { ClaimState } from '../requests/requestInfo'
import { ClipboardIcon, InfoIcon } from '../icons'

// The same bubble as the request pins (requestPinIcon in mapSetup.ts), with the "Du" pill for the user's own.
function RequestSymbol({ state }: { state: ClaimState }) {
    return (
        <span
            className={`map-legend__symbol map-pin--request map-pin--${state}${state === 'mine' ? ' map-legend__symbol--you' : ''}`}
            aria-hidden="true"
        >
            <span className="map-pin__bubble">
                <span className="map-pin__symbol">
                    {/* Moved up like the map pin's clipboard (CLIPBOARD_SVG in mapSetup.ts), so it is centred. */}
                    <ClipboardIcon width={18} height={18} viewBox="0 -0.25 24 24" />
                </span>
            </span>
            {state === 'mine' && <span className="map-pin__you">Du</span>}
        </span>
    )
}

type MapLegendProps = {
    // AGENT and ADMIN also see requests someone else has taken, so they get that row too.
    showTaken: boolean
}

// Explains the pin symbols. A native <details>, so it opens with keyboard and screen readers without extra code.
function MapLegend({ showTaken }: MapLegendProps) {
    return (
        <details className="map-legend">
            <summary className="map-legend__toggle">
                <InfoIcon />
                <span className="visually-hidden">Teckenförklaring</span>
            </summary>
            <ul className="map-legend__list">
                <li>
                    <RequestSymbol state="pending" />
                    Ledigt uppdrag
                </li>
                <li>
                    <RequestSymbol state="mine" />
                    Ditt uppdrag
                </li>
                {showTaken && (
                    <li>
                        <RequestSymbol state="other" />
                        Taget av någon annan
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
