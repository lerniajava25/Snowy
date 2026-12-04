const API_URL = import.meta.env.VITE_API_URL
const API_BASE = `${API_URL}/api/v1`

// Error returned by the backend (ProblemDetail). Network failures throw a TypeError from fetch instead.
export class ApiError extends Error {
    readonly status: number
    readonly code?: string

    constructor(status: number, code?: string) {
        super(`API request failed with status ${status}`)
        this.name = 'ApiError'
        this.status = status
        this.code = code
    }
}

async function toApiError(response: Response): Promise<ApiError> {
    try {
        const problem = await response.json()
        return new ApiError(response.status, typeof problem?.code === 'string' ? problem.code : undefined)
    } catch {
        return new ApiError(response.status)
    }
}

export async function checkBackendHealth(): Promise<boolean> {
    const response = await fetch(`${API_URL}/actuator/health`)

    if (!response.ok) {
        throw new Error('Backend request failed')
    }

    const data = await response.json()

    return data.status === 'UP'
}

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
    const response = await fetch(`${API_BASE}/weather?${query}`, { signal })
    if (!response.ok) {
        throw await toApiError(response)
    }
    return response.json()
}

export type LoginResponse = {
    accessToken: string
    tokenType: 'Bearer'
    expiresAt: string
}

// POST /auth/login. Email is trimmed; the password is sent exactly as entered.
export async function login(email: string, password: string): Promise<LoginResponse> {
    const response = await fetch(`${API_BASE}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim(), password }),
    })

    if (!response.ok) {
        throw await toApiError(response)
    }

    // Guard against unexpected replies (e.g. an HTML redirect page) that are not a LoginResponse.
    const data: unknown = await response.json().catch(() => null)
    if (!isLoginResponse(data)) {
        throw new ApiError(response.status)
    }

    return data
}

function isLoginResponse(data: unknown): data is LoginResponse {
    return (
        typeof data === 'object' &&
        data !== null &&
        typeof (data as LoginResponse).accessToken === 'string' &&
        (data as LoginResponse).accessToken.length > 0
    )
}
