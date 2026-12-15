import districts from './data/pitea-districts.json'

// Frontend-only data. Areas (områden) are not part of the API or the database yet, so nothing here is
// sent to or loaded from the backend, and the backend does not enforce areas. It will take over later.
//
// The areas are the official districts in Piteå municipality (see data/README.md).

export type AreaKind = 'landsdistrikt' | 'stadsdistrikt' | 'norrfjarden' | 'hortlax'

// [latitude, longitude] corners, as Leaflet wants them.
export type Ring = [number, number][]

export type Area = {
    // Stable slug, used in URLs such as /rapporter?omrade=<id>.
    id: string
    // Official district code (distriktskod).
    code: string
    name: string
    kind: AreaKind
    // A district can have several separate parts. Each part is an outer ring followed by any holes.
    parts: Ring[][]
    // Where the name is written: well inside one of the parts.
    labelPoint: [number, number]
}

type DistrictFeature = {
    properties: { distriktskod: string | number; distriktsnamn: string }
    // GeoJSON order: [longitude, latitude].
    geometry:
        | { type: 'Polygon'; coordinates: number[][][] }
        | { type: 'MultiPolygon'; coordinates: number[][][][] }
}

// Each name is placed inside the district's largest part, clear of the other names when the whole municipality
// is shown. Piteå stadsdistrikt is the exception: its largest part is in the archipelago, so its name is on the
// part with the town, south of the measuring places.
const DETAILS: Record<string, Pick<Area, 'id' | 'kind' | 'labelPoint'>> = {
    '325001': { id: 'hortlax', kind: 'hortlax', labelPoint: [65.22041, 21.34017] },
    '325002': { id: 'pitea-stadsdistrikt', kind: 'stadsdistrikt', labelPoint: [65.305, 21.483] },
    '325003': { id: 'pitea-landsdistrikt', kind: 'landsdistrikt', labelPoint: [65.44, 20.25] },
    '325004': { id: 'norrfjarden', kind: 'norrfjarden', labelPoint: [65.45192, 21.5401] },
}

// Ids from before the official districts, when Piteå was split into more parts. Old links still find the district.
export const FORMER_AREA_IDS: ReadonlyMap<string, string> = new Map([
    ['pitea-landsdistrikt-1', 'pitea-landsdistrikt'],
    ['pitea-landsdistrikt-2', 'pitea-landsdistrikt'],
    ['pitea-stadsdistrikt-1', 'pitea-stadsdistrikt'],
    ['pitea-stadsdistrikt-2', 'pitea-stadsdistrikt'],
    ['pitea-stadsdistrikt-3', 'pitea-stadsdistrikt'],
    ['pitea-stadsdistrikt-4', 'pitea-stadsdistrikt'],
])

export const AREAS: Area[] = (districts.features as DistrictFeature[]).map(({ properties, geometry }) => {
    const code = String(properties.distriktskod)
    const parts = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates
    return {
        ...DETAILS[code],
        code,
        name: properties.distriktsnamn,
        parts: parts.map((rings) => rings.map((ring) => ring.map(([longitude, latitude]) => [latitude, longitude]))),
    }
})
