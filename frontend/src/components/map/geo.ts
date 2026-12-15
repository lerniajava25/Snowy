import type { BoundingBox } from '../../services/reports'
import { AREAS, FORMER_AREA_IDS, type Area, type Ring } from './areas'

export type LatLng = { latitude: number; longitude: number }

// A part of the map that reports can be loaded for: a bbox for GET /reports, plus an exact test,
// since the bbox of a polygon or circle also covers points just outside it.
export type ReportRegion = {
    key: string
    bbox: BoundingBox
    contains: (point: LatLng) => boolean
}

const METERS_PER_DEGREE_LATITUDE = 111_320

// Ray casting. The ring is [latitude, longitude] corners, as in areas.ts.
function isInRing({ latitude, longitude }: LatLng, ring: Ring): boolean {
    let inside = false
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [latI, lngI] = ring[i]
        const [latJ, lngJ] = ring[j]
        const crosses =
            latI > latitude !== latJ > latitude &&
            longitude < ((lngJ - lngI) * (latitude - latI)) / (latJ - latI) + lngI
        if (crosses) inside = !inside
    }
    return inside
}

// Inside a part means inside its outer ring and outside its holes.
export function isInPolygon(point: LatLng, parts: Ring[][]): boolean {
    return parts.some(([outer, ...holes]) => isInRing(point, outer) && !holes.some((hole) => isInRing(point, hole)))
}

// The districts share borders but never overlap, so at most one matches.
export function findArea(point: LatLng): Area | undefined {
    return AREAS.find((area) => isInPolygon(point, area.parts))
}

export function findAreaById(id: string | null): Area | undefined {
    if (id === null) return undefined
    const currentId = FORMER_AREA_IDS.get(id) ?? id
    return AREAS.find((area) => area.id === currentId)
}

// The area whose nearest corner is closest. Good enough to name "the nearest area" in a message.
export function nearestArea(point: LatLng): Area {
    let best = AREAS[0]
    let bestDistance = Infinity
    for (const area of AREAS) {
        for (const [latitude, longitude] of area.parts.flat(2)) {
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

// Covers every part of the area.
export function areaBoundingBox(area: Area): BoundingBox {
    const corners = area.parts.flat(2)
    const latitudes = corners.map(([latitude]) => latitude)
    const longitudes = corners.map(([, longitude]) => longitude)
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
            bbox: areaBoundingBox(area),
            contains: (point) => findArea(point)?.id === area.id,
        }
        areaRegions.set(area.id, region)
    }
    return region
}

// One point for the whole area, for a weather forecast. The label point is always inside the district,
// unlike the middle of a district with several parts.
export function areaCenter(area: Area): LatLng {
    const [latitude, longitude] = area.labelPoint
    return { latitude, longitude }
}
