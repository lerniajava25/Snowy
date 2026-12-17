import { useCallback, useEffect, useState } from 'react'
import type { LatLng } from '../components/map/geo'
import { ApiError } from '../services/api'
import { fetchWeather, type WeatherForecast } from '../services/weather'

const refreshIntervalMs = 60_000

export type WeatherRow = {
    // The newest forecast that could be fetched, kept when a later refresh fails.
    forecast?: WeatherForecast
    fetchedAt?: Date
    // Set when the latest fetch failed.
    error?: 'missingEndpoint' | 'forecastUnavailable'
}

// One forecast per point, in the same order. Fetched when the page opens and then every minute until it closes.
// points must keep its identity between renders; a new list starts over. rows is empty until the first answer.
export function useWeatherForecasts(points: LatLng[]) {
    const [rows, setRows] = useState<WeatherRow[]>([])
    const [attempt, setAttempt] = useState(0)
    const [retrying, setRetrying] = useState(false)

    useEffect(() => {
        const controller = new AbortController()
        let nextRefresh: number

        async function refresh() {
            const results = await Promise.allSettled(
                points.map(({ latitude, longitude }) => fetchWeather(latitude, longitude, controller.signal)),
            )
            if (controller.signal.aborted) return

            const fetchedAt = new Date()
            setRows((previous) =>
                results.map((result, index) =>
                    result.status === 'fulfilled'
                        ? { forecast: result.value, fetchedAt }
                        : {
                              ...previous[index],
                              error:
                                  result.reason instanceof ApiError && result.reason.status === 404
                                      ? 'missingEndpoint'
                                      : 'forecastUnavailable',
                          },
                ),
            )
            setRetrying(false)
            nextRefresh = window.setTimeout(() => void refresh(), refreshIntervalMs)
        }

        void refresh()
        return () => {
            controller.abort()
            window.clearTimeout(nextRefresh)
        }
    }, [points, attempt])

    const retry = useCallback(() => {
        setRetrying(true)
        setAttempt((current) => current + 1)
    }, [])

    return { rows, retry, retrying }
}
