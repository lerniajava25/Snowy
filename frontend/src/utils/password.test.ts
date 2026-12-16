import { describe, expect, it } from 'vitest'
import { isPasswordTooLong, isPasswordTooShort, MAX_PASSWORD_BYTES } from './password'

describe('isPasswordTooShort', () => {
    it('requires eight Unicode code points, counting each emoji once', () => {
        expect(isPasswordTooShort('abcdef😀')).toBe(true)
        expect(isPasswordTooShort('abcdefg😀')).toBe(false)
    })

    it('counts spaces without trimming the password', () => {
        expect(isPasswordTooShort('hemligt')).toBe(true)
        expect(isPasswordTooShort('hemligt ')).toBe(false)
    })
})

// The limit is 72 UTF-8 bytes, not 72 characters.
describe('isPasswordTooLong', () => {
    it('allows 72 bytes of plain letters but not 73', () => {
        expect(isPasswordTooLong('a'.repeat(MAX_PASSWORD_BYTES))).toBe(false)
        expect(isPasswordTooLong('a'.repeat(MAX_PASSWORD_BYTES + 1))).toBe(true)
    })

    it('counts å, ä and ö as two bytes each', () => {
        expect(isPasswordTooLong('å'.repeat(36))).toBe(false)
        expect(isPasswordTooLong('ä'.repeat(37))).toBe(true)
        expect(isPasswordTooLong('ö'.repeat(36) + 'a')).toBe(true)
    })

    it('counts an emoji as four bytes', () => {
        expect(isPasswordTooLong('❄️'.repeat(12))).toBe(false)
        expect(isPasswordTooLong('😀'.repeat(18))).toBe(false)
        expect(isPasswordTooLong('😀'.repeat(19))).toBe(true)
    })

    it('allows an empty password here; other rules decide that', () => {
        expect(isPasswordTooLong('')).toBe(false)
    })
})
