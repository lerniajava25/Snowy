import { describe, expect, it } from 'vitest'
import { MAX_SNOW_DEPTH_CM, parseSnowDepthCm, stepSnowDepthCm } from './snowDepth'

describe('parseSnowDepthCm', () => {
    it('accepts whole centimetres, also with spaces around them', () => {
        expect(parseSnowDepthCm('12')).toEqual({ valid: true, cm: 12 })
        expect(parseSnowDepthCm(' 0 ')).toEqual({ valid: true, cm: 0 })
    })

    it('asks for a value when the field is empty', () => {
        expect(parseSnowDepthCm('')).toEqual({ valid: false, error: 'Ange snödjupet i hela centimeter.' })
        expect(parseSnowDepthCm('   ')).toEqual({ valid: false, error: 'Ange snödjupet i hela centimeter.' })
    })

    it('rejects negative depths with their own message', () => {
        expect(parseSnowDepthCm('-3')).toEqual({
            valid: false,
            error: 'Snödjupet kan inte vara negativt. Ange 0 eller mer.',
        })
    })

    it('rejects decimals and other text', () => {
        for (const text of ['12,5', '12.5', '12 cm', 'tolv']) {
            expect(parseSnowDepthCm(text)).toEqual({ valid: false, error: 'Ange snödjupet i hela centimeter.' })
        }
    })

    it(`accepts ${MAX_SNOW_DEPTH_CM} cm but nothing above it`, () => {
        expect(parseSnowDepthCm(String(MAX_SNOW_DEPTH_CM))).toEqual({ valid: true, cm: MAX_SNOW_DEPTH_CM })
        expect(parseSnowDepthCm(String(MAX_SNOW_DEPTH_CM + 1))).toEqual({ valid: false, error: 'Ange högst 9 999 cm.' })
    })
})

describe('stepSnowDepthCm', () => {
    it('steps one centimetre up or down', () => {
        expect(stepSnowDepthCm(12, 1)).toBe('13')
        expect(stepSnowDepthCm(12, -1)).toBe('11')
    })

    it('stays within 0 and the maximum', () => {
        expect(stepSnowDepthCm(0, -1)).toBe('0')
        expect(stepSnowDepthCm(MAX_SNOW_DEPTH_CM, 1)).toBe(String(MAX_SNOW_DEPTH_CM))
    })
})
