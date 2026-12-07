import { useEffect, useState } from 'react'
import { ApiError } from '../services/api'
import { fetchWeather, type PrecipitationRange, type WeatherForecast, type WeatherHour } from '../services/weather'
import ErrorBanner from './ui/ErrorBanner'
import './WeatherPanel.css'

const places = [
    { name: 'Piteå', latitude: 65.32, longitude: 21.48 },
    { name: 'Bergsviken', latitude: 65.309, longitude: 21.389 },
    { name: 'Hortlax', latitude: 65.283, longitude: 21.410 },
    { name: 'Öjebyn', latitude: 65.35, longitude: 21.40 },
    { name: 'Roknäs', latitude: 65.345, longitude: 21.182 },
    { name: 'Rosvik', latitude: 65.427, longitude: 21.693 },
]

const forecastTime = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Europe/Stockholm', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
})
const clockTime = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Europe/Stockholm', hour: '2-digit', minute: '2-digit',
})
const forecastDate = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Europe/Stockholm', year: 'numeric', month: '2-digit', day: '2-digit',
})
const amount = new Intl.NumberFormat('sv-SE', { maximumFractionDigits: 1 })
const precipitationAmount = new Intl.NumberFormat('sv-SE', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
const refreshIntervalMs = 60_000
const precipitationLabels = { RAIN: 'Regn', SNOW: 'Snö', MIXED: 'Snö/regn' }

type WeatherRow = {
    forecast?: WeatherForecast
    error?: 'missingEndpoint' | 'forecastUnavailable'
}

function precipitationText(
    range: PrecipitationRange | null | undefined,
    millimeters: number | null | undefined,
    unitLabel = 'mm nederbörd',
) {
    if (range) {
        if (range.maxMm > 0 && range.maxMm < 0.1) return `Under 0,1 ${unitLabel}`
        return `${precipitationAmount.format(range.minMm)}–${precipitationAmount.format(range.maxMm)} ${unitLabel}`
    }
    if (millimeters == null) return 'Okänt hur mycket nederbörd som väntas'
    if (millimeters > 0 && millimeters < 0.1) return `Under 0,1 ${unitLabel}`
    return `${precipitationAmount.format(millimeters)} ${unitLabel}`
}

function precipitationLabel(hour: WeatherHour) {
    if ((hour.precipitationRange?.maxMm ?? hour.precipitationMm) === 0) return null

    return hour.precipitationType ? precipitationLabels[hour.precipitationType] : null
}

function dailyPrecipitationTypes(from: string, hours: WeatherHour[] = []) {
    const forecastDay = forecastDate.format(new Date(from))
    const types = hours
        .filter(hour => forecastDate.format(new Date(hour.startsAt)) === forecastDay)
        .map(precipitationLabel)
        .filter(type => type !== null)

    return [...new Set(types)].join(', ')
}

function WeatherPanel() {
    const [rows, setRows] = useState<WeatherRow[]>([])
    const [retry, setRetry] = useState(0)
    const [retrying, setRetrying] = useState(false)

    useEffect(() => {
        const controller = new AbortController()
        let nextRefresh: number

        async function refresh() {
            const results = await Promise.allSettled(places.map(({ latitude, longitude }) =>
                fetchWeather(latitude, longitude, controller.signal),
            ))
            if (controller.signal.aborted) return

            setRows(previous => results.map((result, index) => result.status === 'fulfilled'
                ? { forecast: result.value }
                : {
                    forecast: previous[index]?.forecast,
                    error: result.reason instanceof ApiError && result.reason.status === 404
                        ? 'missingEndpoint'
                        : 'forecastUnavailable',
                },
            ))
            setRetrying(false)
            nextRefresh = window.setTimeout(() => void refresh(), refreshIntervalMs)
        }

        void refresh()
        return () => {
            controller.abort()
            window.clearTimeout(nextRefresh)
        }
    }, [retry])

    return (
        <section className="weather-panel" aria-labelledby="weather-heading" aria-busy={rows.length === 0 || retrying}>
            <h2 id="weather-heading">Väderprognos</h2>
            {rows.length === 0 && <span className="visually-hidden" role="status">Hämtar prognoser.</span>}
            {rows.some(row => row.error) && (
                <ErrorBanner
                    message={rows.every(row => row.error === 'missingEndpoint')
                        ? 'Väderfunktionen saknas på den anslutna backendservern. Starta backend med profilen weather-preview och kontrollera VITE_API_URL.'
                        : 'En eller flera prognoser kunde inte uppdateras. Tidigare prognoser visas där de finns.'}
                    retrying={retrying}
                    onRetry={() => {
                        setRetrying(true)
                        setRetry(value => value + 1)
                    }}
                />
            )}
            <ul className="weather-panel__list">
                {places.map(({ name }, index) => {
                    const row = rows[index]
                    const forecast = row?.forecast
                    const dailyTypes = forecast?.precipitationFrom
                        ? dailyPrecipitationTypes(forecast.precipitationFrom, forecast.hourly)
                        : ''
                    return (
                        <li key={name} className="weather-panel__row">
                            {!forecast && <h3>{name}</h3>}
                            {!row && <span className="weather-panel__skeleton" aria-hidden="true" />}
                            {row && !forecast && <p>Prognos saknas.</p>}
                            {forecast && (
                                <details name="weather-places">
                                    <summary className="weather-panel__summary">
                                        <span className="weather-panel__name">{name}</span>
                                        {forecast.precipitationFrom && (
                                            <span className="weather-panel__total">
                                                {row.error ? 'Tidigare prognos från ' : 'Idag från kl. '}
                                                <time dateTime={forecast.precipitationFrom}>
                                                    {(row.error ? forecastTime : clockTime).format(new Date(forecast.precipitationFrom))}
                                                </time>
                                                {' · '}{precipitationText(forecast.todayPrecipitationRange, forecast.todayPrecipitationMm)}
                                                {dailyTypes && <>{' · '}<strong>{dailyTypes}</strong></>}
                                            </span>
                                        )}
                                    </summary>
                                    {forecast.hourly?.length ? (
                                        <ul className="weather-panel__hours" aria-label="Prognos timme för timme">
                                            {forecast.hourly.map(hour => {
                                                const type = precipitationLabel(hour)
                                                const precipitation = precipitationText(
                                                    hour.precipitationRange, hour.precipitationMm, hour.description ? 'mm' : undefined,
                                                )

                                                return (
                                                    <li key={hour.startsAt} className="weather-panel__hour">
                                                        <time dateTime={hour.startsAt}>
                                                            {forecastTime.format(new Date(hour.startsAt))}-{clockTime.format(new Date(hour.endsAt))}
                                                        </time>
                                                        <span>
                                                            {hour.description && <><strong>{hour.description}</strong>{' · '}</>}
                                                            {precipitation}
                                                            {type && <>{' · '}<strong>{type}</strong></>}
                                                        </span>
                                                        {(hour.temperatureC !== null || hour.windSpeedMps !== null) && (
                                                            <span>
                                                                {[
                                                                    hour.temperatureC === null ? null : `${amount.format(hour.temperatureC)} °C`,
                                                                    hour.windSpeedMps === null ? null : `Vind ${amount.format(hour.windSpeedMps)} m/s`,
                                                                ].filter(Boolean).join(' · ')}
                                                            </span>
                                                        )}
                                                    </li>
                                                )
                                            })}
                                        </ul>
                                    ) : <p className="page__text">Starta om backend för att visa timprognosen.</p>}
                                </details>
                            )}
                        </li>
                    )
                })}
            </ul>
            <p className="page__text">Källa: SMHI · Uppdateras var 15:e minut</p>
        </section>
    )
}

export default WeatherPanel
