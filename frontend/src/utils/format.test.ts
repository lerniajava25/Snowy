import { afterEach, describe, expect, it, vi } from 'vitest'
import { formatDayHeading, formatSnowDepth, groupByDay } from './format'

// Local times, so the tests do not depend on the machine's time zone.
const at = (month: number, day: number, hour = 12, year = 2026) => new Date(year, month - 1, day, hour).toISOString()
const NOW = new Date(2026, 11, 15, 12)

describe('formatSnowDepth', () => {
    it('uses a Swedish decimal comma and keeps decimals', () => {
        expect(formatSnowDepth(12.5)).toBe('12,5 cm')
        expect(formatSnowDepth(0)).toBe('0 cm')
        expect(formatSnowDepth(40)).toBe('40 cm')
    })
})

describe('formatDayHeading', () => {
    it('says Idag and Igår for the last two days', () => {
        expect(formatDayHeading(at(12, 15, 1), NOW)).toBe('Idag')
        expect(formatDayHeading(at(12, 14, 23), NOW)).toBe('Igår')
    })

    it('gives the date for older days, with the year only for earlier years', () => {
        expect(formatDayHeading(at(12, 3), NOW)).toBe('3 dec.')
        expect(formatDayHeading(at(12, 3, 12, 2025), NOW)).toBe('3 dec. 2025')
    })
})

describe('groupByDay', () => {
    afterEach(() => {
        vi.useRealTimers()
    })

    it('groups items sorted newest first by local day, keeping their order', () => {
        vi.useFakeTimers()
        vi.setSystemTime(NOW)
        const items = [
            { id: 1, createdAt: at(12, 15, 11) },
            { id: 2, createdAt: at(12, 15, 8) },
            { id: 3, createdAt: at(12, 14, 20) },
            { id: 4, createdAt: at(12, 3, 9) },
            { id: 5, createdAt: at(12, 3, 7, 2025) },
        ]

        const groups = groupByDay(items, (item) => item.createdAt)

        expect(groups.map(({ heading, items }) => [heading, items.map(({ id }) => id)])).toEqual([
            ['Idag', [1, 2]],
            ['Igår', [3]],
            ['3 dec.', [4]],
            ['3 dec. 2025', [5]],
        ])
        // The key tells days apart even when the heading is the same in another year.
        expect(groups[2].key).toBe('2026-12-03')
        expect(groups[3].key).toBe('2025-12-03')
    })

    it('returns no groups for no items', () => {
        expect(groupByDay([], () => '')).toEqual([])
    })
})
