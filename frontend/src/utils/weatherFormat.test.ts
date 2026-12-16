import { describe, expect, it } from 'vitest'
import type { WeatherForecast, WeatherHour } from '../services/weather'
import { dailyPrecipitationTypes, precipitationLabel, precipitationText, weatherSummary } from './weatherFormat'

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
        expect(weatherSummary(forecast())).toBe('−6 °C · Snö 1,2 mm idag · Vind 4 m/s')
    })

    it('says when nothing falls', () => {
        expect(weatherSummary(forecast({ todayPrecipitationMm: 0 }))).toBe('−6 °C · Ingen nederbörd idag · Vind 4 m/s')
    })

    it('leaves out unknown values instead of writing zero', () => {
        expect(weatherSummary(forecast({ temperatureC: null, todayPrecipitationMm: null }))).toBe('Vind 4 m/s')
        expect(
            weatherSummary(forecast({ temperatureC: null, todayPrecipitationMm: null, windSpeedMps: null })),
        ).toBeNull()
    })
})
