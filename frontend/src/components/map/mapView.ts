import type { LatLngExpression, Map as LeafletMap } from 'leaflet'
import type { Area } from './areas'
import { areaBoundingBox } from './geo'

// The sheet covers the lower part of the map, so "center" means the middle of the visible part above it.
export function setViewAboveSheet(target: LeafletMap, center: LatLngExpression, zoom: number, sheet: HTMLElement | null) {
    const sheetHeight = sheet?.offsetHeight ?? 0
    const point = target.project(center, zoom).add([0, sheetHeight / 2])
    target.setView(target.unproject(point, zoom), zoom)
}

// Keeps the area clear of the search field at the top and the bottom sheet.
export function fitAreaAboveSheet(map: LeafletMap, area: Area, sheet: HTMLElement | null) {
    const { south, west, north, east } = areaBoundingBox(area)
    map.fitBounds([[south, west], [north, east]], {
        paddingTopLeft: [24, 140],
        paddingBottomRight: [24, (sheet?.offsetHeight ?? 0) + 16],
    })
}
