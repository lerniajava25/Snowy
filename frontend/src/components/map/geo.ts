import type { BoundingBox } from '../../services/reports'
import { AREAS, type Area } from './areas'

export type LatLng = { latitude: number; longitude: number }

// A part of the map that reports can be loaded for: a bbox for GET /reports, plus an exact test,
// since the bbox of a polygon or circle also covers points just outside it.
export type ReportRegion = {
    key: string
    bbox: BoundingBox
    contains: (point: LatLng) => boolean
}

const METERS_PER_DEGREE_LATITUDE = 111_320

// Ray casting. The polygon is [latitude, longitude] corners, as in areas.ts.
export function isInPolygon({ latitude, longitude }: LatLng, polygon: [number, number][]): boolean {
    let inside = false
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
        const [latI, lngI] = polygon[i]
        const [latJ, lngJ] = polygon[j]
        const crosses =
            latI > latitude !== latJ > latitude &&
            longitude < ((lngJ - lngI) * (latitude - latI)) / (latJ - latI) + lngI
        if (crosses) inside = !inside
    }
    return inside
}

// Later areas are drawn on top (city districts over the larger districts), so they win.
export function findArea(point: LatLng): Area | undefined {
    for (let i = AREAS.length - 1; i >= 0; i--) {
        if (isInPolygon(point, AREAS[i].polygon)) return AREAS[i]
    }
    return undefined
}

export function findAreaById(id: string | null): Area | undefined {
    return id === null ? undefined : AREAS.find((area) => area.id === id)
}

// The area whose nearest corner is closest. Good enough to name "the nearest area" in a message.
export function nearestArea(point: LatLng): Area {
    let best = AREAS[0]
    let bestDistance = Infinity
    for (const area of AREAS) {
        for (const [latitude, longitude] of area.polygon) {
            const distance = distanceInMeters(point, { latitude, longitude })
            if (distance < bestDistance) {
                bestDistance = distance
                best = area
            }
        }
    }
    return best
}

// Equirectangular approximation; accurate enough for distances of a few kilometres.
export function distanceInMeters(a: LatLng, b: LatLng): number {
    const meanLatitude = ((a.latitude + b.latitude) / 2) * (Math.PI / 180)
    const dy = (a.latitude - b.latitude) * METERS_PER_DEGREE_LATITUDE
    const dx = (a.longitude - b.longitude) * METERS_PER_DEGREE_LATITUDE * Math.cos(meanLatitude)
    return Math.hypot(dx, dy)
}

export function polygonBoundingBox(polygon: [number, number][]): BoundingBox {
    const latitudes = polygon.map(([latitude]) => latitude)
    const longitudes = polygon.map(([, longitude]) => longitude)
    return {
        west: Math.min(...longitudes),
        south: Math.min(...latitudes),
        east: Math.max(...longitudes),
        north: Math.max(...latitudes),
    }
}

export function boxAround(point: LatLng, radiusInMeters: number): BoundingBox {
    const latitudeDelta = radiusInMeters / METERS_PER_DEGREE_LATITUDE
    const longitudeDelta = latitudeDelta / Math.cos(point.latitude * (Math.PI / 180))
    return {
        west: Math.max(-180, point.longitude - longitudeDelta),
        south: Math.max(-90, point.latitude - latitudeDelta),
        east: Math.min(180, point.longitude + longitudeDelta),
        north: Math.min(90, point.latitude + latitudeDelta),
    }
}

// Cached, so a region keeps its identity between renders and hooks reload only when it changes.
const areaRegions = new Map<string, ReportRegion>()

export function areaRegion(area: Area): ReportRegion {
    let region = areaRegions.get(area.id)
    if (!region) {
        region = {
            key: `area:${area.id}`,
            bbox: polygonBoundingBox(area.polygon),
            contains: (point) => findArea(point)?.id === area.id,
        }
        areaRegions.set(area.id, region)
    }
    return region
}

// The mean of the corners: close enough to the middle for a weather forecast.
export function areaCenter(area: Area): LatLng {
    const sum = area.polygon.reduce(([lat, lon], [cornerLat, cornerLon]) => [lat + cornerLat, lon + cornerLon], [0, 0])
    return { latitude: sum[0] / area.polygon.length, longitude: sum[1] / area.polygon.length }
}
