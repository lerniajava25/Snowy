import { describe, expect, it } from 'vitest'
import { reportTitle } from '../report/reportTitle'
import type { Ring } from './areas'
import { distanceInMeters, findArea, isInPolygon, nearestArea } from './geo'

// Real places in Piteå municipality, checked against the district boundaries in areas.ts.
const PITEA_CENTRE = { latitude: 65.3172, longitude: 21.4794 }
const NORRFJARDEN = { latitude: 65.45, longitude: 21.55 }
const HORTLAX = { latitude: 65.28, longitude: 21.3 }
const ROSVIK_INLAND = { latitude: 65.4, longitude: 21.2 }
// Out in the Gulf of Bothnia, outside every district.
const AT_SEA = { latitude: 65.1, longitude: 22.0 }

describe('isInPolygon', () => {
    // [latitude, longitude] corners: a 10 x 10 square with a 2 x 2 hole in the middle.
    const outer: Ring = [[0, 0], [0, 10], [10, 10], [10, 0]]
    const hole: Ring = [[4, 4], [4, 6], [6, 6], [6, 4]]

    it('is inside the outer ring and outside its hole', () => {
        expect(isInPolygon({ latitude: 2, longitude: 2 }, [[outer, hole]])).toBe(true)
        expect(isInPolygon({ latitude: 5, longitude: 5 }, [[outer, hole]])).toBe(false)
        expect(isInPolygon({ latitude: 11, longitude: 5 }, [[outer, hole]])).toBe(false)
    })

    it('counts a point in any of several parts', () => {
        const island: Ring = [[20, 20], [20, 22], [22, 22], [22, 20]]
        expect(isInPolygon({ latitude: 21, longitude: 21 }, [[outer], [island]])).toBe(true)
    })
})

describe('findArea', () => {
    it('finds the district a point is in', () => {
        expect(findArea(PITEA_CENTRE)?.name).toBe('Piteå stadsdistrikt')
        expect(findArea(NORRFJARDEN)?.name).toBe('Norrfjärden')
        expect(findArea(HORTLAX)?.name).toBe('Hortlax')
        expect(findArea(ROSVIK_INLAND)?.name).toBe('Piteå landsdistrikt')
    })

    it('finds nothing outside every district', () => {
        expect(findArea(AT_SEA)).toBeUndefined()
    })
})

describe('nearestArea', () => {
    it('names a district for a point outside all of them', () => {
        expect(nearestArea(AT_SEA).name).toBe('Hortlax')
    })
})

describe('distanceInMeters', () => {
    it('is about 111 m for 0.001 degrees of latitude', () => {
        const north = { ...PITEA_CENTRE, latitude: PITEA_CENTRE.latitude + 0.001 }
        expect(distanceInMeters(PITEA_CENTRE, north)).toBeCloseTo(111.3, 1)
    })

    it('is shorter for the same step in longitude this far north', () => {
        const east = { ...PITEA_CENTRE, longitude: PITEA_CENTRE.longitude + 0.001 }
        expect(distanceInMeters(PITEA_CENTRE, east)).toBeCloseTo(46.5, 0)
    })

    it('is 0 for the same point and the same in both directions', () => {
        expect(distanceInMeters(PITEA_CENTRE, PITEA_CENTRE)).toBe(0)
        expect(distanceInMeters(PITEA_CENTRE, HORTLAX)).toBe(distanceInMeters(HORTLAX, PITEA_CENTRE))
    })
})

describe('reportTitle', () => {
    it('is the district name, or "Utanför områdena" outside them', () => {
        expect(reportTitle(PITEA_CENTRE)).toBe('Piteå stadsdistrikt')
        expect(reportTitle(AT_SEA)).toBe('Utanför områdena')
    })
})
