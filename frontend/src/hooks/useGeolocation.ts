import { useCallback, useEffect, useState } from 'react'

export type GeolocationStatus = 'loading' | 'ok' | 'denied' | 'unavailable'

export type GeolocationState = {
    status: GeolocationStatus
    position: { latitude: number; longitude: number } | null
    // Accuracy radius in metres, as reported by the device.
    accuracy: number | null
    // True when the latest fix failed and position is an older one. Fine for the map,
    // but it must not be attached to a new photo as if it were current.
    stale: boolean
}

// Geolocation only works in a secure context (HTTPS or localhost).
const isSupported = typeof navigator !== 'undefined' && 'geolocation' in navigator && window.isSecureContext

const initialState: GeolocationState = {
    status: isSupported ? 'loading' : 'unavailable',
    position: null,
    accuracy: null,
    stale: false,
}

// Follows the device position with high accuracy until the component unmounts.
export function useGeolocation() {
    const [state, setState] = useState<GeolocationState>(initialState)
    const [attempt, setAttempt] = useState(0)

    useEffect(() => {
        if (!isSupported) return

        const watchId = navigator.geolocation.watchPosition(
            ({ coords }) =>
                setState({
                    status: 'ok',
                    position: { latitude: coords.latitude, longitude: coords.longitude },
                    accuracy: coords.accuracy,
                    stale: false,
                }),
            (error) =>
                setState((current) => {
                    if (error.code === error.PERMISSION_DENIED) {
                        return { status: 'denied', position: null, accuracy: null, stale: false }
                    }
                    if (!current.position) return { ...current, status: 'unavailable' }
                    // Timeouts are temporary and watchPosition keeps trying, so keep a known position,
                    // marked as stale until the next successful fix. A retry that fails leaves 'loading',
                    // so the UI can say the position could not be updated instead of waiting forever.
                    return { ...current, status: current.status === 'loading' ? 'unavailable' : current.status, stale: true }
                }),
            { enableHighAccuracy: true, maximumAge: 10_000, timeout: 20_000 },
        )

        return () => navigator.geolocation.clearWatch(watchId)
    }, [attempt])

    // Restarts the watch, e.g. after the user has allowed location in the browser settings.
    const retry = useCallback(() => {
        setState((current) => ({ ...current, status: 'loading' }))
        setAttempt((current) => current + 1)
    }, [])

    // Without geolocation support (or over plain http) a retry can never help, so none is offered.
    return { ...state, retry: isSupported ? retry : undefined }
}
