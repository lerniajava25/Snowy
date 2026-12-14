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
// a different size per kind (not only a different color) and a hidden text label: Leaflet gives
// keyboard-focusable markers role="button", so the label becomes the button's accessible name.
const PIN_SIZE: [number, number] = [44, 44]
const PIN_ANCHOR: [number, number] = [22, 22]
// Measuring places point at the spot with a tail under the circle (map.css), so the anchor is the
// tail's tip: the circle's center (22) + its radius (15) + the tail (6).
const PLACE_PIN_ANCHOR: [number, number] = [22, 43]

// Requests have a larger circle (radius 18) on the same tail.
const REQUEST_PIN_ANCHOR: [number, number] = [22, 46]
const PIN_ANCHORS = { place: PLACE_PIN_ANCHOR, request: REQUEST_PIN_ANCHOR, report: PIN_ANCHOR }

const MAP_PIN_SVG =
    '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.5" ' +
    'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' +
    '<path d="M20 10c0 5-5.5 10.2-7.4 11.8a1 1 0 0 1-1.2 0C9.5 20.2 4 15 4 10a8 8 0 0 1 16 0Z"/>' +
    '<circle cx="12" cy="10" r="3"/></svg>'

// The same ruler as RulerIcon.
const RULER_SVG =
    '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" ' +
    'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' +
    '<rect x="8" y="2.5" width="8" height="19" rx="1.5"/><path d="M8 7h3M8 11h4M8 15h3M8 19h4"/></svg>'

type PinKind = 'place' | 'request' | 'report'

const PIN_SYMBOLS: Record<PinKind, string> = { place: MAP_PIN_SVG, request: RULER_SVG, report: '' }

function escapeHtml(text: string): string {
    return text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`)
}

function pinIcon(kind: PinKind, label: string, extraClass = '', extraHtml = '', afterHtml = '') {
    return divIcon({
        className: `map-pin map-pin--${kind} ${extraClass}`.trim(),
        html: `<span class="map-pin__symbol">${PIN_SYMBOLS[kind]}${extraHtml}</span>${afterHtml}<span class="visually-hidden">${escapeHtml(label)}</span>`,
        iconSize: PIN_SIZE,
        iconAnchor: PIN_ANCHORS[kind],
        popupAnchor: [0, -14],
    })
}

// Shown in the count badge; larger counts show as "9+".
const MAX_BADGE_COUNT = 9

export function formatBadgeCount(count: number): string {
    return count > MAX_BADGE_COUNT ? `${MAX_BADGE_COUNT}+` : String(count)
}

// Measuring place, in the style of a map app's place marker: a white map-pin icon on a blue circle
// with a tail pointing at the spot, and the name beside it. The same for every role. AGENT and ADMIN
// also pass recentCount, shown as a dark count badge on the edge. The hidden label says all of it
// in words, so the visible name and the badge are hidden from screen readers.
export function measuringPlaceIcon(label: string, name: string, recentCount: number, selected: boolean) {
    const classes = selected ? 'map-pin--selected' : ''
    const badge = recentCount > 0 ? `<span class="map-pin__count" aria-hidden="true">${formatBadgeCount(recentCount)}</span>` : ''
    const nameLabel = `<span class="map-pin__label" aria-hidden="true">${escapeHtml(name)}</span>`
    return pinIcon('place', label, classes, badge, nameLabel)
}

// Open measurement request: a ruler on a pin, orange while it waits and blue once someone has taken it.
export function requestPinIcon(label: string, inProgress: boolean, selected: boolean) {
    const classes = [inProgress && 'map-pin--in-progress', selected && 'map-pin--selected'].filter(Boolean).join(' ')
    return pinIcon('request', label, classes)
}

// Report: a small orange dot.
export function reportPinIcon(label: string) {
    return pinIcon('report', label)
}

export const userIcon = divIcon({
    className: 'user-marker',
    iconSize: [20, 20],
    iconAnchor: [10, 10],
})
