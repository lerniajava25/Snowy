import { describe, expect, it } from 'vitest'
import type { WeatherForecast, WeatherHour } from '../services/weather'
import {
    dailyPrecipitationTypes,
    degrees,
    hourColumns,
    precipitationHeadline,
    precipitationLabel,
    precipitationText,
    temperatureRange,
    todayPrecipitation,
    weatherSummary,
    weatherSummaryLabel,
    wholeDegrees,
    windLabel,
} from './weatherFormat'

function hour(overrides: Partial<WeatherHour> = {}): WeatherHour {
    return {
        startsAt: '2026-12-16T12:00:00Z',
        endsAt: '2026-12-16T13:00:00Z',
        temperatureC: -6,
        precipitationMm: 0.5,
        precipitationType: 'SNOW',
        windSpeedMps: 4,
        description: null,
        ...overrides,
    }
}

function forecast(overrides: Partial<WeatherForecast> = {}): WeatherForecast {
    return {
        latitude: 65.32,
        longitude: 21.48,
        temperatureC: -6,
        precipitationMmPerHour: null,
        windSpeedMps: 4,
        description: null,
        forecastAt: '2026-12-16T12:00:00Z',
        source: 'SMHI',
        precipitationFrom: '2026-12-16T12:00:00Z',
        todayPrecipitationMm: 1.2,
        hourly: [hour()],
        ...overrides,
    }
}

describe('precipitationText', () => {
    it.each([
        { name: 'a range', range: { minMm: 0.5, maxMm: 1.2 }, mm: null, text: '0,5–1,2 mm nederbörd' },
        { name: 'a range close to zero', range: { minMm: 0, maxMm: 0.05 }, mm: null, text: 'Under 0,1 mm nederbörd' },
        { name: 'one value', range: null, mm: 2, text: '2,0 mm nederbörd' },
        { name: 'a value close to zero', range: null, mm: 0.05, text: 'Under 0,1 mm nederbörd' },
        { name: 'none', range: null, mm: 0, text: '0,0 mm nederbörd' },
        { name: 'an unknown value, never as zero', range: null, mm: null, text: 'Okänt hur mycket nederbörd som väntas' },
    ])('writes $name', ({ range, mm, text }) => {
        expect(precipitationText(range, mm)).toBe(text)
    })
})

describe('precipitation types', () => {
    it('names the type only when something falls', () => {
        expect(precipitationLabel(hour())).toBe('Snö')
        expect(precipitationLabel(hour({ precipitationType: 'MIXED' }))).toBe('Snö/regn')
        expect(precipitationLabel(hour({ precipitationMm: 0 }))).toBeNull()
        expect(precipitationLabel(hour({ precipitationType: null }))).toBeNull()
    })

    it('lists each type of the day once, by Swedish time', () => {
        const hours = [
            hour(),
            hour({ precipitationType: 'RAIN' }),
            hour(),
            // 00:30 the next day in Sweden.
            hour({ startsAt: '2026-12-16T23:30:00Z', precipitationType: 'MIXED' }),
        ]
        expect(dailyPrecipitationTypes('2026-12-16T12:00:00Z', hours)).toBe('Snö, Regn')
        expect(dailyPrecipitationTypes('2026-12-16T12:00:00Z')).toBe('')
    })
})

describe('weatherSummary', () => {
    it('puts everything known on one line', () => {
        expect(weatherSummary(forecast())).toBe('−6 °C · Snö 1,2 mm · Vind 4 m/s')
    })

    it('says when nothing falls', () => {
        expect(weatherSummary(forecast({ todayPrecipitationMm: 0 }))).toBe('−6 °C · Ingen nederbörd · Vind 4 m/s')
    })

    it('leaves out unknown values instead of writing zero', () => {
        expect(weatherSummary(forecast({ temperatureC: null, todayPrecipitationMm: null }))).toBe('Vind 4 m/s')
        expect(
            weatherSummary(forecast({ temperatureC: null, todayPrecipitationMm: null, windSpeedMps: null })),
        ).toBeNull()
    })
})

describe('weatherSummaryLabel', () => {
    it('reads the same values as a sentence', () => {
        expect(weatherSummaryLabel(forecast({ todayPrecipitationMm: 0 }))).toBe('−6 °C, ingen nederbörd, vind 4 m/s')
    })
})

// 21:00 to 01:00 Swedish time: three hours today and one tomorrow. Temperatures are at the end of each hour.
const dry = { precipitationMm: 0, precipitationType: null }
const evening = [
    hour({ startsAt: '2026-12-16T20:00:00Z', endsAt: '2026-12-16T21:00:00Z', temperatureC: -8, ...dry }),
    hour({ startsAt: '2026-12-16T21:00:00Z', endsAt: '2026-12-16T22:00:00Z', temperatureC: -1.4 }),
    hour({ startsAt: '2026-12-16T22:00:00Z', endsAt: '2026-12-16T23:00:00Z', temperatureC: null, ...dry }),
    hour({ startsAt: '2026-12-16T23:00:00Z', endsAt: '2026-12-17T00:00:00Z', temperatureC: -20 }),
]

describe('degrees', () => {
    it('never writes minus zero', () => {
        expect([degrees(-14.12), degrees(-0.04), wholeDegrees(-13.7), wholeDegrees(-0.4)]).toEqual([
            '−14,1°', '0°', '−14°', '0°',
        ])
    })
})

describe('temperatureRange', () => {
    it('covers now until midnight in Sweden, without unknown values', () => {
        expect(temperatureRange(forecast({ hourly: evening }))).toEqual({ min: -8, max: -1.4 })
        expect(temperatureRange(forecast({ temperatureC: null, hourly: [] }))).toBeNull()
    })
})

describe('todayPrecipitation', () => {
    it('says what falls, how much and from when', () => {
        const today = todayPrecipitation(forecast({ hourly: evening, todayPrecipitationRange: { minMm: 2, maxMm: 4 } }))
        expect(today).toEqual({ none: false, amount: '2–4', type: 'Snö', fromHour: '22' })
        expect(precipitationHeadline(today!)).toBe('Snö 2–4 mm från kl. 22')
    })

    it('leaves the hour out when it already falls', () => {
        const today = todayPrecipitation(forecast({ todayPrecipitationMm: 0.05 }))
        expect(precipitationHeadline(today!)).toBe('Snö under 0,1 mm')
    })

    it('does not count tomorrow, and never shows an unknown amount as zero', () => {
        const tomorrowOnly = [evening[0], evening[3]]
        expect(todayPrecipitation(forecast({ hourly: tomorrowOnly, todayPrecipitationMm: 0 }))).toMatchObject({
            none: true, amount: '0', fromHour: null,
        })
        expect(todayPrecipitation(forecast({ todayPrecipitationMm: null }))).toBeNull()
    })
})

describe('windLabel', () => {
    it.each([
        [3.9, 'Svag vind'], [3.96, 'Måttlig vind'], [4, 'Måttlig vind'], [8, 'Frisk vind'], [14, 'Frisk vind'], [14.1, 'Hård vind'],
    ])('calls %s m/s %s', (speed, label) => {
        expect(windLabel(speed)).toBe(label)
    })
})

describe('hourColumns', () => {
    it('shows the temperature at the start of each hour and what falls during it', () => {
        const columns = hourColumns(forecast({ temperatureC: -13.7, hourly: evening }))
        expect(columns.map(({ label, temperature, precipitation }) => [label, temperature, precipitation])).toEqual([
            ['Nu', '−14°', null],
            ['22', '−8°', 'SNOW'],
            ['23', '−1°', null],
            ['00', null, 'SNOW'],
        ])
        expect(columns.map(({ description }) => description)).toEqual([
            'Nu, −14 grader, uppehåll', 'kl. 22, −8 grader, snö', 'kl. 23, −1 grad, uppehåll', 'kl. 00, snö',
        ])
    })

    it('does not call unknown precipitation dry', () => {
        const [now] = hourColumns(forecast({ hourly: [hour({ precipitationMm: null, precipitationType: null })] }))
        expect(now.description).toBe('Nu, −6 grader')
    })
})
