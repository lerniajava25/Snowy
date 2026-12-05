import type { Map as LeafletMap } from 'leaflet'
import { useCallback, useEffect, useState } from 'react'
import { ApiError } from '../services/api'
import { getErrorMessage } from '../services/errorMessages'
import { listAllReports, type BoundingBox } from '../services/reports'
import type { ReportResponse } from '../types/api'

const DEBOUNCE_MS = 400

type LoadStatus = 'loading' | 'loaded' | 'error'

// Loads all reports in the visible map area once the map has stopped moving.
// A newer move cancels the outdated request. Shown reports stay until the new result arrives.
export function useVisibleReports(map: LeafletMap | null) {
    const [reports, setReports] = useState<ReportResponse[]>([])
    const [status, setStatus] = useState<LoadStatus>('loading')
    const [error, setError] = useState<string | null>(null)
    const [attempt, setAttempt] = useState(0)

    useEffect(() => {
        if (!map) return

        let controller: AbortController | null = null
        let timer: ReturnType<typeof setTimeout> | undefined

        const load = () => {
            const current = new AbortController()
            controller = current
            setStatus('loading')

            listAllReports({ bbox: toBoundingBox(map) }, current.signal)
                .then((items) => {
                    if (current.signal.aborted) return
                    setReports(items)
                    setError(null)
                    setStatus('loaded')
                })
                .catch((loadError: unknown) => {
                    if (current.signal.aborted) return
                    // No message for 401: the session has ended and RequireAuth shows the login page.
                    if (loadError instanceof ApiError && loadError.status === 401) return
                    const message = getErrorMessage(loadError)
                    if (message) {
                        setError(message)
                        setStatus('error')
                    }
                })
        }

        const scheduleLoad = () => {
            controller?.abort()
            clearTimeout(timer)
            timer = setTimeout(load, DEBOUNCE_MS)
        }

        map.on('moveend', scheduleLoad)
        scheduleLoad()

        return () => {
            map.off('moveend', scheduleLoad)
            clearTimeout(timer)
            controller?.abort()
        }
    }, [map, attempt])

    const retry = useCallback(() => {
        setStatus('loading')
        setAttempt((current) => current + 1)
    }, [])

    return { reports, status, error, retry }
}

// The contract rejects boxes outside valid coordinates, so clamp what Leaflet reports at low zoom.
function toBoundingBox(map: LeafletMap): BoundingBox {
    const bounds = map.getBounds()
    const clamp = (value: number, limit: number) => Math.min(limit, Math.max(-limit, value))

    return {
        west: clamp(bounds.getWest(), 180),
        south: clamp(bounds.getSouth(), 90),
        east: clamp(bounds.getEast(), 180),
        north: clamp(bounds.getNorth(), 90),
    }
}
