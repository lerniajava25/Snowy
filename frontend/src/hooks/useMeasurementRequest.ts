import { useCallback, useEffect, useState } from 'react'
import { ApiError } from '../services/api'
import { getErrorMessage } from '../services/errorMessages'
import { getMeasurementRequest } from '../services/measurementRequests'
import type { Id, MeasurementRequestResponse } from '../types/api'

// Loads one measurement request. id is null when the address has no valid ID.
// unavailable: missing, or not visible to this user. The server never says which.
export function useMeasurementRequest(id: Id | null) {
    const [request, setRequest] = useState<MeasurementRequestResponse | null>(null)
    const [unavailable, setUnavailable] = useState(id === null)
    const [loadError, setLoadError] = useState<string | null>(null)
    const [attempt, setAttempt] = useState(0)
    const [loadedAttempt, setLoadedAttempt] = useState<number | null>(null)

    useEffect(() => {
        if (id === null) return
        const controller = new AbortController()
        getMeasurementRequest(id, controller.signal)
            .then((loaded) => {
                if (controller.signal.aborted) return
                setRequest(loaded)
                setLoadError(null)
                setLoadedAttempt(attempt)
            })
            .catch((error: unknown) => {
                if (controller.signal.aborted) return
                // 401: the session has ended and RequireAuth shows the login page.
                if (error instanceof ApiError && error.status === 401) return
                if (error instanceof ApiError && error.status === 404) setUnavailable(true)
                else setLoadError(getErrorMessage(error))
                setLoadedAttempt(attempt)
            })
        return () => controller.abort()
    }, [id, attempt])

    const reload = useCallback(() => setAttempt((current) => current + 1), [])

    return { request, setRequest, unavailable, setUnavailable, loadError, loading: loadedAttempt !== attempt, reload }
}
