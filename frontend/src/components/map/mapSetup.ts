import { Control, Icon, Map as LeafletMap, divIcon } from 'leaflet'
import markerIcon2xUrl from 'leaflet/dist/images/marker-icon-2x.png'
import markerIconUrl from 'leaflet/dist/images/marker-icon.png'
import markerShadowUrl from 'leaflet/dist/images/marker-shadow.png'
import 'leaflet/dist/leaflet.css'
import './map.css'

// Leaflet looks up its default marker images relative to its CSS file, which breaks once Vite bundles
// the assets. Use the bundled URLs directly instead.
delete (Icon.Default.prototype as { _getIconUrl?: unknown })._getIconUrl
Icon.Default.mergeOptions({
    iconUrl: markerIconUrl,
    iconRetinaUrl: markerIcon2xUrl,
    shadowUrl: markerShadowUrl,
})

// Swedish accessible labels for Leaflet's built-in controls (Leaflet uses the title as aria-label).
Control.Zoom.mergeOptions({ zoomInTitle: 'Zooma in', zoomOutTitle: 'Zooma ut' })
// The popup close button's label is hard-coded in English, so it is replaced when a popup opens.
LeafletMap.addInitHook(function (this: LeafletMap) {
    this.on('popupopen', (event) => {
        const closeButton = event.popup.getElement()?.querySelector('.leaflet-popup-close-button')
        closeButton?.setAttribute('aria-label', 'Stäng')
    })
})

// Shown when the user's location is denied or unavailable: central Piteå.
export const DEFAULT_CENTER: [number, number] = [65.3172, 21.4794]
export const DEFAULT_ZOOM = 13
export const USER_ZOOM = 16

export const TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'
// Opens in a new tab: leaving the app would end the session and lose an unsent report.
export const TILE_ATTRIBUTION =
    '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a>-bidragsgivare'

// The photo location in the report flow.
export const reportIcon = divIcon({
    className: 'report-marker',
    iconSize: [24, 24],
    iconAnchor: [12, 12],
    popupAnchor: [0, -12],
})

// Map page pins are styled in map.css with the shared design tokens. Each pin has a 44px touch target,
// a different size and shape per kind (not only a different color) and a hidden text label: Leaflet gives
// keyboard-focusable markers role="button", so the label becomes the button's accessible name.
const PIN_SIZE: [number, number] = [44, 44]
const PIN_ANCHOR: [number, number] = [22, 22]
// Requests point at the spot with a tail under the circle (map.css), so the anchor is the tail's tip:
// the circle's center (22) + its radius (18) + the tail (6).
const REQUEST_PIN_ANCHOR: [number, number] = [22, 46]
const PIN_ANCHORS = { request: REQUEST_PIN_ANCHOR, report: PIN_ANCHOR }

// The same clipboard as ClipboardIcon, the Uppdrag tab's icon. Its strokes span y 2.5–21, so the viewBox is
// moved up 0.25 to put that box in the middle of the circle.
const CLIPBOARD_SVG =
    '<svg viewBox="0 -0.25 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" ' +
    'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' +
    '<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 2.5h6v3H9z"/>' +
    '<path d="M11 10.5h4M11 14h4M11 17.5h4M8.5 10.5h.01M8.5 14h.01M8.5 17.5h.01"/></svg>'

type PinKind = 'request' | 'report'

const PIN_SYMBOLS: Record<PinKind, string> = { request: CLIPBOARD_SVG, report: '' }

function escapeHtml(text: string): string {
    return text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`)
}

function pinIcon(kind: PinKind, label: string, extraClass = '') {
    return divIcon({
        className: `map-pin map-pin--${kind} ${extraClass}`.trim(),
        html: `<span class="map-pin__symbol">${PIN_SYMBOLS[kind]}</span><span class="visually-hidden">${escapeHtml(label)}</span>`,
        iconSize: PIN_SIZE,
        iconAnchor: PIN_ANCHORS[kind],
        popupAnchor: [0, -14],
    })
}

// Open measurement request: a clipboard bubble, orange while it waits and blue once someone has taken it.
export function requestPinIcon(label: string, inProgress: boolean, selected: boolean) {
    const classes = [inProgress && 'map-pin--in-progress', selected && 'map-pin--selected'].filter(Boolean).join(' ')
    return pinIcon('request', label, classes)
}

// Report: a small blue dot.
export function reportPinIcon(label: string) {
    return pinIcon('report', label)
}

export const userIcon = divIcon({
    className: 'user-marker',
    iconSize: [20, 20],
    iconAnchor: [10, 10],
})
