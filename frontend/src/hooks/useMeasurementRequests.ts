import { useCallback, useEffect, useState } from 'react'
import { ApiError } from '../services/api'
import { getErrorMessage } from '../services/errorMessages'
import { listAllMeasurementRequests } from '../services/measurementRequests'
import type { MeasurementRequestResponse } from '../types/api'

type LoadStatus = 'loading' | 'loaded' | 'error'

// Loads every visible measurement request once. The endpoint has no bbox, so all pages are fetched
// and the map shows them by their own coordinates. Leaving the page cancels the request.
export function useMeasurementRequests() {
    const [requests, setRequests] = useState<MeasurementRequestResponse[]>([])
    const [status, setStatus] = useState<LoadStatus>('loading')
    const [error, setError] = useState<string | null>(null)
    const [attempt, setAttempt] = useState(0)

    useEffect(() => {
        const controller = new AbortController()

        listAllMeasurementRequests({}, controller.signal)
            .then((items) => {
                if (controller.signal.aborted) return
                setRequests(items)
                setError(null)
                setStatus('loaded')
            })
            .catch((loadError: unknown) => {
                if (controller.signal.aborted) return
                // No message for 401: the session has ended and RequireAuth shows the login page.
                if (loadError instanceof ApiError && loadError.status === 401) return
                const message = getErrorMessage(loadError)
                if (message) {
                    setError(message)
                    setStatus('error')
                }
            })

        return () => controller.abort()
    }, [attempt])

    const retry = useCallback(() => {
        setStatus('loading')
        setAttempt((current) => current + 1)
    }, [])

    return { requests, status, error, retry }
}
