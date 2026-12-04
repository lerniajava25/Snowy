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

// Markers are styled in map.css with the shared design tokens.
export const reportIcon = divIcon({
    className: 'report-marker',
    iconSize: [24, 24],
    iconAnchor: [12, 12],
    popupAnchor: [0, -12],
})

export const userIcon = divIcon({
    className: 'user-marker',
    iconSize: [20, 20],
    iconAnchor: [10, 10],
})
