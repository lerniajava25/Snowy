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
export const TILE_ATTRIBUTION =
    '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>-bidragsgivare'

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

const MAP_PIN_SVG =
    '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.25" ' +
    'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' +
    '<path d="M20 10c0 5-5.5 10.2-7.4 11.8a1 1 0 0 1-1.2 0C9.5 20.2 4 15 4 10a8 8 0 0 1 16 0Z"/>' +
    '<circle cx="12" cy="10" r="3"/></svg>'

function escapeHtml(text: string): string {
    return text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`)
}

function pinIcon(kind: 'place' | 'report', label: string, extraClass = '') {
    return divIcon({
        className: `map-pin map-pin--${kind} ${extraClass}`.trim(),
        html: `<span class="map-pin__symbol">${kind === 'place' ? MAP_PIN_SVG : ''}</span><span class="visually-hidden">${escapeHtml(label)}</span>`,
        iconSize: PIN_SIZE,
        iconAnchor: PIN_ANCHOR,
        popupAnchor: [0, -14],
    })
}

// How a measuring place pin is marked:
// USER sees the priority as the icon color (red Hög, orange Medel, blue Låg); AGENT and ADMIN
// see an orange dot on the edge when the place has a recent report. 'none' draws the plain blue pin.
export type PlaceBadge = 'high' | 'medium' | 'recent' | 'none'

// Measuring place: a map-pin icon in a white circle, colored or with a dot per PlaceBadge.
export function measuringPlaceIcon(label: string, badge: PlaceBadge, selected: boolean) {
    const classes = `map-pin--badge-${badge}${selected ? ' map-pin--selected' : ''}`
    return pinIcon('place', label, classes)
}

// Report: a small black dot.
export function reportPinIcon(label: string) {
    return pinIcon('report', label)
}

export const userIcon = divIcon({
    className: 'user-marker',
    iconSize: [20, 20],
    iconAnchor: [10, 10],
})
