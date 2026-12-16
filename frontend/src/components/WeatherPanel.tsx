import { useEffect, useState } from 'react'
import { ApiError } from '../services/api'
import { fetchWeather, type WeatherForecast } from '../services/weather'
import {
    amount,
    clockTime,
    dailyPrecipitationTypes,
    forecastTime,
    precipitationLabel,
    precipitationText,
} from '../utils/weatherFormat'
import { ChevronRightIcon } from './icons'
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

const refreshIntervalMs = 60_000

type WeatherRow = {
    forecast?: WeatherForecast
    error?: 'missingEndpoint' | 'forecastUnavailable'
}

function WeatherPanel() {
    const [expanded, setExpanded] = useState(false)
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
        <section className="weather-panel" aria-labelledby="weather-heading">
            <h2 id="weather-heading">
                <button
                    type="button"
                    className="weather-panel__toggle"
                    aria-expanded={expanded}
                    aria-controls="weather-forecast"
                    onClick={() => setExpanded(value => !value)}
                >
                    Väderprognos
                    <ChevronRightIcon />
                </button>
            </h2>
            <div id="weather-forecast" className="weather-panel__content" hidden={!expanded} aria-busy={rows.length === 0 || retrying}>
                {rows.length === 0 && <span className="visually-hidden" role="status">Hämtar prognoser.</span>}
                {rows.some(row => row.error) && (
                    <ErrorBanner
                        message={rows.every(row => row.error === 'missingEndpoint')
                            ? 'Väderfunktionen är inte tillgänglig just nu.'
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
            </div>
        </section>
    )
}

export default WeatherPanel
