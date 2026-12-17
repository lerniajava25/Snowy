import { useEffect, useState, useSyncExternalStore } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { hasRole } from '../../auth/roles'
import { getCurrentUser, subscribeToSession } from '../../auth/session'
import { fetchWeather } from '../../services/weather'
import { weatherSummary, weatherSummaryLabel } from '../../utils/weatherFormat'
import { ChevronRightIcon, SnowflakeIcon } from '../icons'
import ErrorBanner from '../ui/ErrorBanner'
import type { Area } from './areas'
import { areaCenter } from './geo'

type Result = {
    areaId: string
    attempt: number
    // Text for the row; null when every value is unknown (a USER then gets no row).
    summary: string | null
    // The same values for the link's accessible name.
    label: string
    failed: boolean
}

// AGENT and ADMIN open "Väder idag" for the area from the row; for a USER it is plain text. That is only a UI
// choice: the forecast is not sensitive, and the backend gives it to every role.
// A failed request shows an error banner with retry; the rest of the sheet works without it.
function AreaWeather({ area }: { area: Area }) {
    const me = useSyncExternalStore(subscribeToSession, getCurrentUser)
    const navigate = useNavigate()
    const [attempt, setAttempt] = useState(0)
    const [result, setResult] = useState<Result | null>(null)

    useEffect(() => {
        const controller = new AbortController()
        const { latitude, longitude } = areaCenter(area)
        fetchWeather(latitude, longitude, controller.signal)
            .then((forecast) => {
                if (controller.signal.aborted) return
                setResult({
                    areaId: area.id,
                    attempt,
                    summary: weatherSummary(forecast),
                    label: weatherSummaryLabel(forecast),
                    failed: false,
                })
            })
            .catch(() => {
                if (!controller.signal.aborted) setResult({ areaId: area.id, attempt, summary: null, label: '', failed: true })
            })
        return () => controller.abort()
    }, [area, attempt])

    // First load for this area: a quiet placeholder of the same size, no spinner.
    if (result?.areaId !== area.id) {
        return <div className="area-weather area-weather--loading" aria-hidden="true" />
    }

    // Without a summary the link still leads to the other places' forecasts.
    const link = hasRole(me?.role ?? null, 'AGENT') && (
        <Link
            to={`/vader?omrade=${area.id}`}
            className="area-weather area-weather--link"
            aria-label={result.summary ? `Väder i ${area.name}: ${result.label}. Visa prognos` : undefined}
            // Left in the map's own history entry, so Back opens the map with this area again.
            onClick={() => navigate(`/karta?omrade=${area.id}`, { replace: true })}
        >
            <SnowflakeIcon className="area-weather__icon" />
            <span className="area-weather__text">{result.summary ?? 'Visa väderprognoser'}</span>
            <ChevronRightIcon className="area-weather__chevron" />
        </Link>
    )

    if (result.failed) {
        return (
            <>
                <ErrorBanner
                    message="Väderprognosen från SMHI kunde inte hämtas."
                    onRetry={() => setAttempt((current) => current + 1)}
                    // The banner stays visible while retrying; only its button shows progress.
                    retrying={result.attempt !== attempt}
                />
                {link}
            </>
        )
    }

    if (link) return link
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
