import { canRenewSession, checkDeadline, renewalDue, renewalTime, renewSession, USE_MOCK_API } from '../services/api'
import { withSessionTimeout } from './sessionTimeout'
import { fetchCurrentUser } from '../services/users'
import { clearAccessToken, getDeadlines, getSessionId, getUnconfirmedLogoutId, setCurrentUser, subscribeToSession } from './session'
import { activeMarker, activeSessionId, listenForSessionChanges, marker, pendingLogoutId } from './sessionCoordination'

export type SessionPhase = 'loading' | 'ready' | 'profile-error' | 'storage-error'

// Started once at the browser entry point, outside React's StrictMode remounts.
export function startSession(update: (phase: SessionPhase) => void) {
    let timer: number | undefined
    let revision = 0
    const lifecycle = new AbortController()
    let suspended: { id: string; end: number } | null = null

    async function loadProfile(id: string, version: number) {
        try {
            const user = await withSessionTimeout(signal => fetchCurrentUser(signal), lifecycle.signal)
            checkDeadline()
            if (version === revision && id === getSessionId()) setCurrentUser(user)
        } catch {
            if (version === revision && id === getSessionId()) {
                update('profile-error')
                return
            }
        }
        if (version === revision) update('ready')
    }

    async function restore(expected: string, end?: number) {
        const version = ++revision
        update('loading')
        try {
            await renewSession(expected, lifecycle.signal, end)
            const id = getSessionId()
            if (id === expected && version === revision) return loadProfile(id, version)
        } catch (error) {
            // The timeout can also expire before the lock is acquired.
            if (version === revision && error instanceof DOMException && error.name === 'AbortError'
                && !getUnconfirmedLogoutId() && !getSessionId()) clearAccessToken('renewal-uncertain')
        }
        if (version === revision) update('ready')
    }

    function sync(initial = false) {
        try {
            const shared = marker()
            if (suspended && shared !== activeMarker(suspended.id) && !shared.startsWith('rotating:')) suspended = null
            const id = getSessionId()
            if (id && shared === activeMarker(id)) return
            if (!initial && (shared.startsWith('rotating:') || shared.startsWith('login:'))) return
            ++revision
            const pendingLogout = pendingLogoutId(shared)
            if (pendingLogout) {
                clearAccessToken('logout-unconfirmed', pendingLogout)
                update('ready')
                return
            }
            if (id || getUnconfirmedLogoutId()) clearAccessToken()
            const expected = activeSessionId(shared) ?? (initial && shared.startsWith('rotating:')
                ? activeSessionId(shared.slice('rotating:'.length)) : null)
            if (canRenewSession() && expected) {
                if (suspended?.id === expected && document.hidden) return
                const end = suspended?.id === expected ? suspended.end : undefined
                suspended = null
                if (end === undefined || Date.now() < end) void restore(expected, end)
                else update('ready')
                return
            }
            if (shared.startsWith('uncertain:')) clearAccessToken('renewal-uncertain')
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
        suspended = null
        const deadline = document.hidden ? times.access : renewalTime() ?? times.access
        timer = window.setTimeout(wake, Math.max(0, deadline - Date.now()))
    }

    function wake() {
        checkDeadline()
        if (suspended && !document.hidden) {
            sync()
            return
        }
        if (!getSessionId()) return
        sync()
        if (!getSessionId()) return
        const id = getSessionId()
        const times = getDeadlines()
        if (!times || !id) return
        if (document.hidden && Date.now() >= times.access) {
            if (marker() === activeMarker(id) && renewalTime() !== null) suspended = { id, end: times.session }
            clearAccessToken('session-expired')
            update('ready')
            return
        }
        if (!document.hidden && renewalDue()) {
            window.clearTimeout(timer)
            timer = window.setTimeout(checkDeadline, Math.max(0, times.session - Date.now()))
            void renewSession(id, lifecycle.signal).catch(() => {
                if (getSessionId() === id && marker() !== 'logout:' + activeMarker(id)) clearAccessToken('renewal-uncertain')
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
            lifecycle.abort()
            window.clearTimeout(timer)
            unsubscribe()
            stopListening?.()
            window.removeEventListener('focus', wake)
            window.removeEventListener('pageshow', wake)
            document.removeEventListener('visibilitychange', wake)
        },
    }
}
