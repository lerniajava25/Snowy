import { describe, expect, it } from 'vitest'
import type { Role } from '../types/api'
import { hasRole } from './roles'

describe('hasRole', () => {
    // USER < AGENT < ADMIN: each role has its own rights and those below it.
    const cases: [Role, Role, boolean][] = [
        ['USER', 'USER', true],
        ['USER', 'AGENT', false],
        ['USER', 'ADMIN', false],
        ['AGENT', 'USER', true],
        ['AGENT', 'AGENT', true],
        ['AGENT', 'ADMIN', false],
        ['ADMIN', 'USER', true],
        ['ADMIN', 'AGENT', true],
        ['ADMIN', 'ADMIN', true],
    ]

    it.each(cases)('%s has %s: %s', (current, required, expected) => {
        expect(hasRole(current, required)).toBe(expected)
    })

    it('gives a signed-out user no role at all', () => {
        expect(hasRole(null, 'USER')).toBe(false)
        expect(hasRole(null, 'ADMIN')).toBe(false)
    })
})
