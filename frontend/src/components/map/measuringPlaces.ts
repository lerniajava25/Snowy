// TEMPORARY: frontend-only data. Measuring places (mätplatser) are not part of the API or the database yet,
// so nothing here is sent to or loaded from the backend. The points lie about 45 m from the mock seed
// report locations in central Piteå, so both pins stay visible and the reports still count for the place. Reports are linked to a place only by distance (see PLACE_RADIUS_METERS), never by an ID.
// Replace this file when measuring places are added to the contract.
import type { Area } from './areas'
import { boxAround, distanceInMeters, findArea, type LatLng, type ReportRegion } from './geo'

// TEMPORARY: priority is mock data too. The API has no priority yet.
// NONE: the place has no priority; it shows no tag and a grey pin.
export type Priority = 'HIGH' | 'MEDIUM' | 'LOW' | 'NONE'

export const priorityLabels: Record<Priority, string> = {
    HIGH: 'Hög',
    MEDIUM: 'Medel',
    LOW: 'Låg',
    NONE: 'Ingen',
}

export type MeasuringPlace = LatLng & {
    // Stable slug, used in URLs such as /rapporter?matplats=<id>.
    id: string
    name: string
    priority: Priority
}

// Reports within this distance of a place count as measurements of that place.
export const PLACE_RADIUS_METERS = 100

export const MEASURING_PLACES: MeasuringPlace[] = [
    { id: 'matplats-1', name: 'Mätplats 1', priority: 'HIGH', latitude: 65.3175, longitude: 21.48 },
    { id: 'matplats-2', name: 'Mätplats 2', priority: 'LOW', latitude: 65.3208, longitude: 21.4763 },
    { id: 'matplats-3', name: 'Mätplats 3', priority: 'MEDIUM', latitude: 65.3133, longitude: 21.4825 },
    { id: 'matplats-4', name: 'Mätplats 4', priority: 'HIGH', latitude: 65.3247, longitude: 21.4667 },
    { id: 'matplats-5', name: 'Mätplats 5', priority: 'LOW', latitude: 65.3294, longitude: 21.4935 },
    { id: 'matplats-6', name: 'Mätplats 6', priority: 'NONE', latitude: 65.3195, longitude: 21.4885 },
]

export function findPlaceById(id: string | null): MeasuringPlace | undefined {
    return id === null ? undefined : MEASURING_PLACES.find((place) => place.id === id)
}

export function placesInArea(area: Area): MeasuringPlace[] {
    return MEASURING_PLACES.filter((place) => findArea(place)?.id === area.id)
}

export function areaOfPlace(place: MeasuringPlace): Area | undefined {
    return findArea(place)
}

// The closest place within PLACE_RADIUS_METERS of a point, if any.
export function placeNear(point: LatLng): MeasuringPlace | undefined {
    let best: MeasuringPlace | undefined
    let bestDistance = PLACE_RADIUS_METERS
    for (const place of MEASURING_PLACES) {
        const distance = distanceInMeters(point, place)
        if (distance <= bestDistance) {
            bestDistance = distance
            best = place
        }
    }
    return best
}

const placeRegions = new Map<string, ReportRegion>()

// A small bbox around the place for GET /reports, then an exact distance check.
export function placeRegion(place: MeasuringPlace): ReportRegion {
    let region = placeRegions.get(place.id)
    if (!region) {
        region = {
            key: `place:${place.id}`,
            bbox: boxAround(place, PLACE_RADIUS_METERS),
            contains: (point) => placeNear(point)?.id === place.id,
        }
        placeRegions.set(place.id, region)
    }
    return region
}
