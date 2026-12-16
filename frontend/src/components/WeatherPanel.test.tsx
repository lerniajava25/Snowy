import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../services/api'
import { fetchWeather, type WeatherForecast } from '../services/weather'
import WeatherPanel from './WeatherPanel'

vi.mock('../services/weather')

const forecast: WeatherForecast = {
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
    hourly: [
        {
            startsAt: '2026-12-16T12:00:00Z',
            endsAt: '2026-12-16T13:00:00Z',
            temperatureC: -6,
            precipitationMm: 0.5,
            precipitationType: 'SNOW',
            windSpeedMps: null,
            description: null,
        },
    ],
}

// The panel loads again every minute, so the clock is controlled here.
const settle = (ms = 0) => act(() => vi.advanceTimersByTimeAsync(ms))
const forecastToggle = () => screen.getByRole('button', { name: 'Väderprognos' })
const places = () => screen.getAllByRole('group')
// Rosvik only, by its longitude.
const failForRosvik = async (_latitude: number, longitude: number) => {
    if (longitude === 21.693) throw new ApiError(503)
    return forecast
}

beforeEach(() => {
    vi.useFakeTimers()
    vi.mocked(fetchWeather).mockReset().mockResolvedValue(forecast)
})

afterEach(() => {
    vi.useRealTimers()
})

describe('WeatherPanel', () => {
    it('shows the forecast for every place, with the hours in Swedish time', async () => {
        render(<WeatherPanel />)
        fireEvent.click(forecastToggle())
        expect(screen.getByRole('status')).toHaveTextContent('Hämtar prognoser.')
        await settle()

        expect(places()).toHaveLength(6)
        const rosvik = within(places()[5])
        expect(rosvik.getByText('Rosvik')).toBeInTheDocument()
        expect(places()[5]).toHaveTextContent('Idag från kl. 13:00 · 1,2 mm nederbörd · Snö')
        expect(places()[5]).toHaveTextContent('13:00-14:00')
        expect(places()[5]).toHaveTextContent('−6 °C')
        // Unknown wind is left out, not shown as zero.
        expect(places()[5]).not.toHaveTextContent('Vind')
    })

    it('loads again every minute until the page closes', async () => {
        const { unmount } = render(<WeatherPanel />)
        await settle()
        expect(fetchWeather).toHaveBeenCalledTimes(6)
        await settle(60_000)
        expect(fetchWeather).toHaveBeenCalledTimes(12)

        unmount()
        await settle(120_000)
        expect(fetchWeather).toHaveBeenCalledTimes(12)
    })
})

describe('WeatherPanel errors', () => {
    it('shows the other places when one fails, and can load again', async () => {
        vi.mocked(fetchWeather).mockImplementation(failForRosvik)
        render(<WeatherPanel />)
        fireEvent.click(forecastToggle())
        await settle()

        expect(screen.getByRole('alert')).toHaveTextContent('En eller flera prognoser kunde inte uppdateras.')
        expect(places()).toHaveLength(5)
        expect(screen.getByText('Prognos saknas.')).toBeInTheDocument()

        vi.mocked(fetchWeather).mockResolvedValue(forecast)
        fireEvent.click(screen.getByRole('button', { name: 'Försök igen' }))
        await settle()
        expect(places()).toHaveLength(6)
        expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    })

    it('keeps an earlier forecast when a refresh fails, and says that it is old', async () => {
        render(<WeatherPanel />)
        fireEvent.click(forecastToggle())
        await settle()
        vi.mocked(fetchWeather).mockImplementation(failForRosvik)
        await settle(60_000)

        expect(places()).toHaveLength(6)
        expect(places()[5]).toHaveTextContent('Tidigare prognos från')
        expect(places()[0]).not.toHaveTextContent('Tidigare prognos från')
    })

    it('explains it when the server has no weather at all', async () => {
        vi.mocked(fetchWeather).mockRejectedValue(new ApiError(404))
        render(<WeatherPanel />)
        fireEvent.click(forecastToggle())
        await settle()
        expect(screen.getByRole('alert')).toHaveTextContent('Väderfunktionen är inte tillgänglig just nu.')
    })
})
