import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, sendAuthorized } from './api'
import { fetchWeather, isWeatherPreviewEnabled } from './weather'

// The shared client has its own tests; here it only matters what is sent through it.
vi.mock('./api', async (importOriginal) => ({
    ...(await importOriginal<typeof import('./api')>()),
    sendAuthorized: vi.fn(),
}))

const forecast = { latitude: 65.32, longitude: 21.48, forecastAt: '2026-12-16T08:00:00Z', source: 'SMHI' }
const { signal } = new AbortController()

beforeEach(() => {
    vi.mocked(sendAuthorized).mockReset()
})

afterEach(() => {
    vi.unstubAllEnvs()
})

describe('weather', () => {
    it('asks the backend for a place, also when the rest of the API is mocked', async () => {
        vi.mocked(sendAuthorized).mockResolvedValue(new Response(JSON.stringify(forecast)))
        expect(await fetchWeather(65.32, 21.48, signal)).toEqual(forecast)
        expect(sendAuthorized).toHaveBeenCalledExactlyOnceWith(
            '/weather?latitude=65.32&longitude=21.48',
            { signal },
            { useBackend: true },
        )
    })

    it.each([
        { value: 'true', enabled: true },
        { value: 'false', enabled: false },
        { value: '', enabled: false },
    ])('is shown only when the preview is on: "$value"', ({ value, enabled }) => {
        vi.stubEnv('VITE_WEATHER_PREVIEW', value)
        expect(isWeatherPreviewEnabled()).toBe(enabled)
    })

    it('is never shown in production', () => {
        vi.stubEnv('VITE_WEATHER_PREVIEW', 'true')
        vi.stubEnv('DEV', false)
        expect(isWeatherPreviewEnabled()).toBe(false)
    })

    it('passes a failure on', async () => {
        const failure = new ApiError(404)
        vi.mocked(sendAuthorized).mockRejectedValue(failure)
        await expect(fetchWeather(65.32, 21.48, signal)).rejects.toBe(failure)
    })

    it('refuses a forecast from another source', async () => {
        vi.mocked(sendAuthorized).mockResolvedValue(new Response(JSON.stringify({ ...forecast, source: 'YR' })))
        await expect(fetchWeather(65.32, 21.48, signal)).rejects.toBeInstanceOf(ApiError)
    })
})
