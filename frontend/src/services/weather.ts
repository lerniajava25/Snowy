import { readJson, sendAuthorized } from './api'

export type PrecipitationRange = {
    minMm: number
    maxMm: number
}

export type WeatherHour = {
    startsAt: string
    endsAt: string
    temperatureC: number | null
    precipitationMm: number | null
    precipitationRange?: PrecipitationRange | null
    precipitationType?: 'RAIN' | 'SNOW' | 'MIXED' | null
    windSpeedMps: number | null
    description: string | null
}

export type WeatherForecast = {
    latitude: number
    longitude: number
    temperatureC: number | null
    precipitationMmPerHour: number | null
    windSpeedMps: number | null
    description: string | null
    forecastAt: string
    source: 'SMHI'
    precipitationFrom?: string
    todayPrecipitationMm?: number | null
    todayPrecipitationRange?: PrecipitationRange | null
    hourly?: WeatherHour[]
}

// GET /weather is provisional (docs/api-contract.md: "do not integrate before review") and only exists when
// the backend runs with the weather-preview profile, so weather is shown in development behind a flag only.
export function isWeatherPreviewEnabled(): boolean {
    return import.meta.env.DEV && import.meta.env.VITE_WEATHER_PREVIEW === 'true'
}

// Always asks the backend, also in mock mode (the mock has no weather).
export async function fetchWeather(latitude: number, longitude: number, signal: AbortSignal): Promise<WeatherForecast> {
    const query = new URLSearchParams({ latitude: String(latitude), longitude: String(longitude) })
    const response = await sendAuthorized(`/weather?${query}`, { signal }, { useBackend: true })
    return readJson(response, isWeatherForecast)
}

// Checks the fields every caller relies on; the optional ones are read defensively where they are used.
function isWeatherForecast(data: unknown): data is WeatherForecast {
    if (typeof data !== 'object' || data === null) return false
    const value = data as Record<string, unknown>

    return (
        typeof value.latitude === 'number' &&
        typeof value.longitude === 'number' &&
        typeof value.forecastAt === 'string' &&
        value.source === 'SMHI'
    )
}
