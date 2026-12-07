import { send, toApiError } from './api'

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

export async function fetchWeather(latitude: number, longitude: number, signal: AbortSignal): Promise<WeatherForecast> {
    const query = new URLSearchParams({ latitude: String(latitude), longitude: String(longitude) })
    const response = await send(`/weather?${query}`, { signal }, { useBackend: true })
    if (!response.ok) {
        throw await toApiError(response)
    }
    return response.json()
}
