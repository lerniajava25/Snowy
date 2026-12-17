import { checkDeadline, renewalDue, renewSession, USE_MOCK_API } from '../services/api'
import { fetchCurrentUser } from '../services/users'
import { clearAccessToken, getDeadlines, getSessionId, setCurrentUser, subscribeToSession } from './session'
import { listenForSessionChanges, marker } from './sessionCoordination'

export type SessionPhase = 'loading' | 'ready' | 'profile-error' | 'storage-error'

// Started once at the browser entry point, outside React's StrictMode remounts.
export function startSession(update: (phase: SessionPhase) => void) {
    let timer: number | undefined
    let revision = 0

    async function loadProfile(id: string, version: number) {
        try {
            const user = await fetchCurrentUser()
            if (version === revision && id === getSessionId()) setCurrentUser(user)
        } catch {
            if (version === revision && id === getSessionId()) {
                update('profile-error')
                return
            }
        }
        if (version === revision) update('ready')
    }

    async function restore() {
        const version = ++revision
        update('loading')
        try {
            await renewSession()
            const id = getSessionId()
            if (id && version === revision) return loadProfile(id, version)
        } catch {
            // renewSession distinguishes expired credentials from an uncertain rotation.
        }
        if (version === revision) update('ready')
    }

    function sync(initial = false) {
        try {
            const shared = marker()
            const id = getSessionId()
            if (shared === id || (id && shared === 'logout:' + id)) return
            if (!initial && (shared.startsWith('rotating:') || shared.startsWith('login:'))) return
            ++revision
            if (id) clearAccessToken()
            if (navigator.locks && (shared.startsWith('active:') || !shared || shared.startsWith('rotating:')
                || shared.startsWith('login:'))) {
                void restore()
                return
            }
            if (shared.startsWith('uncertain:')) clearAccessToken('renewal-uncertain')
            if (shared.startsWith('logout:')) clearAccessToken('logout-unconfirmed')
            update('ready')
        } catch {
            clearAccessToken()
            update('storage-error')
        }
    }

    function schedule() {
        window.clearTimeout(timer)
        const times = getDeadlines()
        if (!times) return
        const renew = navigator.locks && times.access < times.session - 1000 && !document.hidden
        const deadline = renew ? times.access - 60_000 : navigator.locks ? times.session : times.access
        timer = window.setTimeout(wake, Math.max(0, deadline - Date.now()))
    }

    function wake() {
        if (USE_MOCK_API) return
        checkDeadline()
        if (!getSessionId()) return
        sync()
        if (!getSessionId()) return
        const id = getSessionId()
        const times = getDeadlines()
        if (!times || !id) return
        window.clearTimeout(timer)
        // Even a stalled renewal or logout must not outlive the fixed deadline.
        timer = window.setTimeout(checkDeadline, Math.max(0, times.session - Date.now()))
        if (marker() === 'logout:' + id) return
        if (!document.hidden && navigator.locks && renewalDue()) {
            void renewSession().catch(() => {
                if (getSessionId() === id && marker() !== 'logout:' + id) clearAccessToken('renewal-uncertain')
            })
        } else schedule()
    }

    const unsubscribe = subscribeToSession(schedule)
    const stopListening = USE_MOCK_API ? undefined : listenForSessionChanges(() => sync())
    if (USE_MOCK_API) update('ready')
    else sync(true)
    window.addEventListener('focus', wake)
    window.addEventListener('pageshow', wake)
    document.addEventListener('visibilitychange', wake)

    return {
        retry() {
            const id = getSessionId()
            if (!id) return sync(true)
            update('loading')
            void loadProfile(id, ++revision)
        },
        dispose() {
            ++revision
            window.clearTimeout(timer)
            unsubscribe()
            stopListening?.()
            window.removeEventListener('focus', wake)
            window.removeEventListener('pageshow', wake)
            document.removeEventListener('visibilitychange', wake)
        },
    }
}
