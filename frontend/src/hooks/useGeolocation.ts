import { useCallback, useEffect, useState } from 'react'

export type GeolocationStatus = 'loading' | 'ok' | 'denied' | 'unavailable'

export type GeolocationState = {
    status: GeolocationStatus
    position: { latitude: number; longitude: number } | null
    // Accuracy radius in metres, as reported by the device.
    accuracy: number | null
}

// Geolocation only works in a secure context (HTTPS or localhost).
const isSupported = typeof navigator !== 'undefined' && 'geolocation' in navigator && window.isSecureContext

const initialState: GeolocationState = {
    status: isSupported ? 'loading' : 'unavailable',
    position: null,
    accuracy: null,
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
                }),
            (error) =>
                setState((current) => {
                    if (error.code === error.PERMISSION_DENIED) {
                        return { status: 'denied', position: null, accuracy: null }
                    }
                    // Timeouts are temporary and watchPosition keeps trying, so keep a known position.
                    return current.position ? current : { ...current, status: 'unavailable' }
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
