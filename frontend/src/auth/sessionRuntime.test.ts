import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { getAccessToken, getCurrentUser, getSessionId, getSignOutNotice, clearAccessToken } from './session'
import { CoordinationError, mark, marker } from './sessionCoordination'
import { startSession } from './sessionRuntime'
import { createSessionObjectUrl, login, logout, renewSession, sendAuthorized, WriteNotRetriedError } from '../services/api'

vi.hoisted(() => {
    vi.stubEnv('VITE_API_URL', 'http://localhost:8080')
    vi.stubEnv('VITE_USE_MOCK_API', 'false')
})

const fetchMock = vi.fn<(request: Request) => Promise<Response>>()
const phase = vi.fn()
let runtime: ReturnType<typeof startSession> | undefined
const now = Date.parse('2026-12-17T10:00:00Z')
const deadline = now + 120 * 3600_000
const me = { id: 1, email: 'a@example.test', firstName: 'A', lastName: 'B', role: 'USER',
    organization: { id: 1, name: 'North' } }

function grant(accessToken: string, end = deadline) {
    return Response.json({
        accessToken,
        tokenType: 'Bearer',
        expiresAt: new Date(Math.min(Date.now() + 900_000, end)).toISOString(),
        sessionExpiresAt: new Date(end).toISOString(),
    })
}

function paths() {
    return fetchMock.mock.calls.map(([request]) => new URL(request.url).pathname.replace('/api/v1', ''))
}

function locks(value: unknown) {
    Object.defineProperty(navigator, 'locks', { configurable: true, value })
}

beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(now)
    localStorage.clear()
    phase.mockReset()
    vi.stubGlobal('fetch', fetchMock.mockReset())
    vi.stubGlobal('BroadcastChannel', undefined)
    let queue = Promise.resolve<unknown>(undefined)
    locks({ request: (_key: string, _options: LockOptions, run: () => Promise<unknown>) => {
        const result = queue.then(run)
        queue = result.catch(() => undefined)
        return result
    } })
})

afterEach(() => {
    runtime?.dispose()
    runtime = undefined
    localStorage.clear()
    vi.unstubAllGlobals()
    vi.useRealTimers()
    Reflect.deleteProperty(navigator, 'locks')
})

async function restore() {
    fetchMock.mockResolvedValueOnce(grant('access-one')).mockResolvedValueOnce(Response.json(me))
    runtime = startSession(phase)
    expect(phase).toHaveBeenLastCalledWith('loading')
    await vi.advanceTimersByTimeAsync(0)
    expect(phase).toHaveBeenLastCalledWith('ready')
    expect(getCurrentUser()).toEqual(me)
}

it('restores by cookie before showing the app and never persists a credential', async () => {
    await restore()
    expect(paths()).toEqual(['/auth/refresh', '/users/me'])
    const [refresh, profile] = fetchMock.mock.calls.map(([request]) => request)
    expect(refresh.credentials).toBe('include')
    expect(refresh.headers.get('X-Snowy-CSRF')).toBe('1')
    expect(refresh.headers.has('Authorization')).toBe(false)
    expect(profile.headers.get('Authorization')).toBe('Bearer access-one')
    expect(JSON.stringify(localStorage)).not.toContain('access-one')
    expect(sessionStorage.length).toBe(0)
})

it('renews early, preserves private images and handles waking after JWT expiry', async () => {
    await restore()
    const id = getSessionId()
    fetchMock.mockImplementation(async () => grant('access-' + Date.now()))
    await vi.advanceTimersByTimeAsync(840_000)
    expect(paths()).toEqual(['/auth/refresh', '/users/me', '/auth/refresh'])
    expect(getSessionId()).toBe(id)
    expect(createSessionObjectUrl(new Blob(), id)).toBeTruthy()
    vi.setSystemTime(now + 4 * 3600_000)
    window.dispatchEvent(new Event('focus'))
    window.dispatchEvent(new Event('pageshow'))
    await vi.advanceTimersByTimeAsync(0)
    expect(fetchMock).toHaveBeenCalledTimes(4)
    expect(getCurrentUser()).toEqual(me)
})

it('keeps the original deadline even if a later response claims more time', async () => {
    await restore()
    fetchMock.mockResolvedValueOnce(grant('renewed', deadline + 60_000))
    await renewSession()
    vi.setSystemTime(deadline)
    window.dispatchEvent(new Event('focus'))
    expect(getAccessToken()).toBeNull()
    expect(getSignOutNotice()).toBe('session-expired')
    expect(fetchMock).toHaveBeenCalledTimes(3)
})

it('coalesces concurrent 401s and retries only safe reads with the replacement token', async () => {
    await restore()
    fetchMock.mockImplementation(async request => {
        if (request.url.endsWith('/refresh')) return grant('access-two')
        return new Response(null, { status: request.headers.get('Authorization') === 'Bearer access-two' ? 200 : 401 })
    })
    await Promise.all([sendAuthorized('/one'), sendAuthorized('/two')])
    expect(paths().slice(2)).toEqual(['/one', '/two', '/auth/refresh', '/one', '/two'])
})

it('does not repeat a write or loop after another 401', async () => {
    await restore()
    fetchMock.mockImplementation(async request => request.url.endsWith('/refresh')
        ? grant('renewed') : new Response(null, { status: 401 }))
    await expect(sendAuthorized('/reports', { method: 'POST' })).rejects.toBeInstanceOf(WriteNotRetriedError)
    expect(paths().filter(path => path === '/reports')).toHaveLength(1)
    await expect(sendAuthorized('/users')).rejects.toMatchObject({ status: 401 })
    expect(paths().slice(2)).toEqual(['/reports', '/auth/refresh', '/users', '/auth/refresh', '/users'])
    expect(getAccessToken()).toBeNull()
})

it.each(['network', '503'])('blocks automatic reuse after uncertain refresh (%s), even after reload', async mode => {
    await restore()
    if (mode === 'network') fetchMock.mockRejectedValueOnce(new TypeError('offline'))
    else fetchMock.mockResolvedValueOnce(new Response(null, { status: 503 }))
    await expect(renewSession()).rejects.toBeDefined()
    expect(getSignOutNotice()).toBe('renewal-uncertain')
    expect(marker()).toMatch(/^uncertain:/)
    runtime?.dispose()
    runtime = startSession(phase)
    await vi.advanceTimersByTimeAsync(0)
    expect(fetchMock).toHaveBeenCalledTimes(3)
    expect(getSignOutNotice()).toBe('renewal-uncertain')
})

it('retries only the profile after a temporary profile failure', async () => {
    fetchMock.mockResolvedValueOnce(grant('access')).mockResolvedValueOnce(new Response(null, { status: 503 }))
    runtime = startSession(phase)
    await vi.advanceTimersByTimeAsync(0)
    expect(phase).toHaveBeenLastCalledWith('profile-error')
    fetchMock.mockResolvedValueOnce(Response.json(me))
    runtime.retry()
    await vi.advanceTimersByTimeAsync(0)
    expect(paths()).toEqual(['/auth/refresh', '/users/me', '/users/me'])
    expect(getCurrentUser()).toEqual(me)
})

it('requires confirmation of server logout and allows explicit retry', async () => {
    await restore()
    fetchMock.mockRejectedValueOnce(new TypeError('offline'))
    await expect(logout()).rejects.toBeInstanceOf(TypeError)
    expect(getAccessToken()).toBe('access-one')
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }))
    await logout()
    expect(getAccessToken()).toBeNull()
    expect(paths().slice(2)).toEqual(['/auth/logout', '/auth/logout'])
    expect(fetchMock.mock.calls[3][0].credentials).toBe('include')
})

it('rejects a delayed refresh after a generation change', async () => {
    await restore()
    fetchMock.mockImplementationOnce(async () => {
        mark('out:other-tab')
        window.dispatchEvent(new StorageEvent('storage', { key: 'snowy.session.v1' }))
        return grant('late')
    })
    await expect(renewSession()).rejects.toBeDefined()
    expect(getAccessToken()).toBeNull()
    expect(getCurrentUser()).toBeNull()
})

it('does not restore or send a conflicting login without locks or IndexedDB', async () => {
    locks(undefined)
    vi.stubGlobal('indexedDB', undefined)
    runtime = startSession(phase)
    expect(phase).toHaveBeenLastCalledWith('ready')
    await expect(login('a@example.test', 'password')).rejects.toBeInstanceOf(CoordinationError)
    expect(fetchMock).not.toHaveBeenCalled()
})

it('does not bring back a session cleared while a response was delayed', async () => {
    await restore()
    fetchMock.mockImplementationOnce(async () => {
        clearAccessToken()
        return grant('late')
    })
    await expect(renewSession()).rejects.toBeDefined()
    expect(getAccessToken()).toBeNull()
})

it('reacts to a cross-tab logout without sharing the bearer', async () => {
    let notify = () => {}
    const post = vi.fn()
    vi.stubGlobal('BroadcastChannel', class {
        set onmessage(callback: () => void) { notify = callback }
        postMessage = post
        close() {}
    })
    await restore()
    mark('out:another-tab')
    expect(post).toHaveBeenCalledWith('changed')
    notify()
    expect(getCurrentUser()).toBeNull()
    expect(getAccessToken()).toBeNull()
})

it('uses separate IndexedDB claims and releases, never refreshes without Web Locks', async () => {
    locks(undefined)
    const changes: string[] = []
    const store = { add: () => changes.push('claim'), delete: () => changes.push('release') }
    const database = {
        close: vi.fn(),
        transaction: () => {
            const tx = { objectStore: () => store, oncomplete: () => {} }
            void Promise.resolve().then(() => tx.oncomplete())
            return tx
        },
    }
    vi.stubGlobal('indexedDB', { open: () => {
        const open = { result: database, onsuccess: () => {} }
        void Promise.resolve().then(() => open.onsuccess())
        return open
    } })
    runtime = startSession(phase)
    fetchMock.mockImplementationOnce(async () => {
        changes.push('login')
        return grant('local')
    })
    await login('a@example.test', 'password')
    expect(changes).toEqual(['claim', 'login', 'release'])
    await vi.advanceTimersByTimeAsync(900_000)
    expect(getAccessToken()).toBeNull()
    expect(paths()).toEqual(['/auth/login'])
})

it('does not rotate after confirmed logout even when refresh was queued', async () => {
    await restore()
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }))
    const ending = logout()
    await expect(renewSession()).rejects.toMatchObject({ status: 401 })
    await ending
    expect(paths()).toEqual(['/auth/refresh', '/users/me', '/auth/logout'])
    expect(getSessionId()).toBeNull()
})
