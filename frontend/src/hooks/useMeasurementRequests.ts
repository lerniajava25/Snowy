import { useEffect, useSyncExternalStore } from 'react'
import { getSessionId, getCurrentUser, subscribeToSession } from '../auth/session'
import { ApiError } from '../services/api'
import { getErrorMessage } from '../services/errorMessages'
import { listAllMeasurementRequests } from '../services/measurementRequests'
import type { Id, MeasurementRequestResponse } from '../types/api'

type RequestsState = {
    // Every request the user may see, newest first. null until the first load has finished.
    requests: MeasurementRequestResponse[] | null
    loading: boolean
    // The latest load failed. Requests that are already loaded stay.
    error: string | null
}

// One list for the board, the badge in the navbar and the map, so they always agree and it is fetched once.
// Like the session it lives in memory only.
const EMPTY: RequestsState = { requests: null, loading: false, error: null }
let state = EMPTY
let currentLoad: AbortController | null = null
const listeners = new Set<() => void>()

function setState(next: RequestsState) {
    state = next
    listeners.forEach((listener) => listener())
}

function subscribe(listener: () => void): () => void {
    listeners.add(listener)
    return () => listeners.delete(listener)
}

function load() {
    currentLoad?.abort()
    const controller = new AbortController()
    currentLoad = controller
    setState({ ...state, loading: true })

    listAllMeasurementRequests({}, controller.signal)
        .then((requests) => {
            if (controller.signal.aborted) return
            currentLoad = null
            setState({ requests, loading: false, error: null })
        })
        .catch((error: unknown) => {
            if (controller.signal.aborted) return
            currentLoad = null
            // No message for 401: the session has ended and RequireAuth shows the login page.
            const signedOut = error instanceof ApiError && error.status === 401
            setState({ ...state, loading: false, error: signedOut ? null : getErrorMessage(error) })
        })
}

// After a change that the list does not know about, such as a completed request. Drops a load that started earlier.
export function reloadMeasurementRequests() {
    if (getCurrentUser() !== null) load()
}

// Loads again, unless a load is already running (returning to the app fires both focus and visibilitychange).
export function refreshMeasurementRequests() {
    if (!currentLoad) load()
}

// After the server has confirmed a change: shows it at once and then loads the list again. A load that started
// before the change is dropped, since it may hold the old status. null: the user may no longer see the request.
// sessionId: the session identity from when the change was sent. The session may have ended, or another user signed in,
// while it was on its way; their list must never get it.
export function applyMeasurementRequest(id: Id, changed: MeasurementRequestResponse | null, sessionId: string | null) {
    if (sessionId === null || sessionId !== getSessionId()) return
    if (state.requests) {
        const isKnown = state.requests.some((request) => request.id === id)
        let requests: MeasurementRequestResponse[]
        if (!changed) requests = state.requests.filter((request) => request.id !== id)
        else if (isKnown) requests = state.requests.map((request) => (request.id === id ? changed : request))
        else requests = [changed, ...state.requests]
        setState({ ...state, requests })
    }
    load()
}

function clear() {
    currentLoad?.abort()
    currentLoad = null
    setState(EMPTY)
}

// Keeps the list fresh while someone is signed in: at start and when they return to the app. Never on a timer.
// Used once, by AppLayout.
export function useMeasurementRequestsLoader() {
    const userId = useSyncExternalStore(subscribeToSession, () => getCurrentUser()?.id ?? null)

    useEffect(() => {
        if (userId === null) return
        const refreshIfVisible = () => {
            if (document.visibilityState === 'visible') refreshMeasurementRequests()
        }
        load()
        window.addEventListener('focus', refreshIfVisible)
        document.addEventListener('visibilitychange', refreshIfVisible)
        return () => {
            window.removeEventListener('focus', refreshIfVisible)
            document.removeEventListener('visibilitychange', refreshIfVisible)
            // The next user must never see this one's requests.
            clear()
        }
    }, [userId])
}

export function useMeasurementRequests() {
    const { requests, loading, error } = useSyncExternalStore(subscribe, () => state)
    return { requests, loading, error, retry: refreshMeasurementRequests }
}
