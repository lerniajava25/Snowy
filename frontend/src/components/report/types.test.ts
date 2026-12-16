import { describe, expect, it } from 'vitest'
import {
    buildDescription,
    commentLimitWith,
    confirmedSurfaceLabel,
    isValidCoordinates,
    splitDescription,
    surfaceOtherPrefix,
} from './types'

describe('an own surface ("Annat") in the description', () => {
    it('can be written and read back with the comment', () => {
        const description = buildDescription(surfaceOtherPrefix('Grus'), 'Vid bron.\nHalt.')
        expect(splitDescription({ surfaceType: 'UNKNOWN', description })).toEqual({
            other: 'Grus',
            comment: 'Vid bron.\nHalt.',
        })
    })

    it('leaves exactly the rest of the 1000 characters for the comment', () => {
        const prefix = surfaceOtherPrefix('Grus')
        expect(commentLimitWith('')).toBe(1000)
        expect(buildDescription(prefix, 'a'.repeat(commentLimitWith(prefix)))).toHaveLength(1000)
    })

    it('reads the older format', () => {
        expect(splitDescription({ surfaceType: 'UNKNOWN', description: 'Väglag: Grus. Vid bron' })).toEqual({
            other: 'Grus',
            comment: 'Vid bron',
        })
    })

    it('keeps the whole text when it is not clear where the older format ends', () => {
        const description = 'Väglag: Grus. Sand. Vid bron'
        expect(splitDescription({ surfaceType: 'UNKNOWN', description })).toEqual({ other: '', comment: description })
    })

    it('never takes an own comment for a surface when another one is confirmed', () => {
        const description = 'Väglag:\nGrus'
        expect(splitDescription({ surfaceType: 'ICE', description })).toEqual({ other: '', comment: description })
    })

    it('handles a report without a description', () => {
        expect(splitDescription({ surfaceType: 'UNKNOWN', description: null })).toEqual({ other: '', comment: '' })
    })
})

describe('confirmedSurfaceLabel', () => {
    it.each([
        { surfaceType: 'PACKED_SNOW', description: null, label: 'Packad snö' },
        { surfaceType: 'UNKNOWN', description: 'Väglag:\nGrus', label: 'Annat' },
        { surfaceType: 'UNKNOWN', description: 'Vid bron', label: 'Okänt' },
        { surfaceType: null, description: 'Väglag:\nGrus', label: null },
    ] as const)('is $label for $surfaceType', ({ surfaceType, description, label }) => {
        expect(confirmedSurfaceLabel({ surfaceType, description })).toBe(label)
    })
})

describe('isValidCoordinates', () => {
    it('accepts places on earth, also zero', () => {
        expect(isValidCoordinates({ latitude: 65.3, longitude: 21.4 })).toBe(true)
        expect(isValidCoordinates({ latitude: 0, longitude: 0 })).toBe(true)
        expect(isValidCoordinates({ latitude: -90, longitude: 180 })).toBe(true)
    })

    it('refuses everything else', () => {
        expect(isValidCoordinates(null)).toBe(false)
        expect(isValidCoordinates({ latitude: 90.1, longitude: 0 })).toBe(false)
        expect(isValidCoordinates({ latitude: 0, longitude: -180.1 })).toBe(false)
        expect(isValidCoordinates({ latitude: NaN, longitude: 0 })).toBe(false)
    })
})
