import { useEffect, useState } from 'react'
import { fetchWeather } from '../../services/weather'
import { weatherSummary } from '../../utils/weatherFormat'
import { SnowflakeIcon } from '../icons'
import ErrorBanner from '../ui/ErrorBanner'
import type { Area } from './areas'
import { areaCenter } from './geo'

type Result = {
    areaId: string
    attempt: number
    // Text for the row; null when every value is unknown (the row is then left out).
    summary: string | null
    failed: boolean
}

// One-line SMHI summary for the area sheet, for every role. Development preview only: AreaSheet renders it
// when isWeatherPreviewEnabled() (GET /weather is provisional and needs the backend's weather-preview profile).
// A failed request shows an error banner with retry; the rest of the sheet works without it.
function AreaWeather({ area }: { area: Area }) {
    const [attempt, setAttempt] = useState(0)
    const [result, setResult] = useState<Result | null>(null)

    useEffect(() => {
        const controller = new AbortController()
        const { latitude, longitude } = areaCenter(area)
        fetchWeather(latitude, longitude, controller.signal)
            .then((forecast) => setResult({ areaId: area.id, attempt, summary: weatherSummary(forecast), failed: false }))
            .catch(() => {
                if (!controller.signal.aborted) setResult({ areaId: area.id, attempt, summary: null, failed: true })
            })
        return () => controller.abort()
    }, [area, attempt])

    // First load for this area: a quiet placeholder of the same size, no spinner.
    if (result?.areaId !== area.id) {
        return <div className="area-weather area-weather--loading" aria-hidden="true" />
    }

    if (result.failed) {
        return (
            <ErrorBanner
                message="Väderprognosen från SMHI kunde inte hämtas."
                onRetry={() => setAttempt((current) => current + 1)}
                // The banner stays visible while retrying; only its button shows progress.
                retrying={result.attempt !== attempt}
            />
        )
    }

    if (!result.summary) return null

    return (
        <p className="area-weather">
            <SnowflakeIcon className="area-weather__icon" />
            <span className="area-weather__text">{result.summary}</span>
            <span className="visually-hidden"> Källa: SMHI</span>
        </p>
    )
}

export default AreaWeather
