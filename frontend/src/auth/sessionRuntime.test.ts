import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { getAccessToken, getCurrentUser, getSessionId, getSignOutNotice, clearAccessToken } from './session'
import { CoordinationError, exclusive, getLockNotice, getLockReleaseError, mark, marker, recoverAbandonedClaim } from './sessionCoordination'
import { fetchCurrentUser } from '../services/users'
import { startSession } from './sessionRuntime'
import { createSessionObjectUrl, login, logout, renewalDue, renewSession, sendAuthorized, WriteNotRetriedError } from '../services/api'

vi.hoisted(() => {
    vi.stubEnv('VITE_API_URL', 'http://localhost:8080')
    vi.stubEnv('VITE_USE_MOCK_API', 'false')
})

const fetchMock = vi.fn<(request: Request) => Promise<Response>>()
const phase = vi.fn()
let runtime: ReturnType<typeof startSession> | undefined
const now = Date.parse('2026-12-17T10:00:00Z')
const deadline = now + 120 * 3600_000
const sid = '550e8400-e29b-41d4-a716-446655440000'
const other = '550e8400-e29b-41d4-a716-446655440001'
const me = { id: 1, email: 'a@example.test', firstName: 'A', lastName: 'B', role: 'USER',
    organization: { id: 1, name: 'North' } }

function grant(accessToken: string, end = deadline, sessionId: string | null = sid, lifetime = 900_000) {
    return Response.json({
        sessionId: sessionId ?? undefined,
        accessToken,
        tokenType: 'Bearer',
        expiresAt: new Date(Math.min(Date.now() + lifetime, end)).toISOString(),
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
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    vi.useRealTimers()
    Reflect.deleteProperty(navigator, 'locks')
})

async function restore() {
    mark('active:' + sid)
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
    expect(refresh.headers.get('X-Snowy-Session-Id')).toBe(sid)
    expect(getSessionId()).toBe(sid)
    expect(refresh.headers.has('Authorization')).toBe(false)
    expect(profile.headers.get('Authorization')).toBe('Bearer access-one')
    expect(JSON.stringify(localStorage)).not.toContain('access-one')
    expect(sessionStorage.length).toBe(0)
})

it.each(['', 'active:', 'active:123-456-789-123', 'active:1-2-3-4-5', sid, 'active:' + sid + ':extra'])(
    'requires login without a valid active marker (%s)', async value => {
        if (value) mark(value)
        runtime = startSession(phase)
        await vi.advanceTimersByTimeAsync(0)
        expect(phase).toHaveBeenLastCalledWith('ready')
        expect(fetchMock).not.toHaveBeenCalled()
        expect(getSessionId()).toBeNull()
    },
)

it.each([other, 'invalid', null])('rejects a refresh response with session ID %s and clears private state', async id => {
    await restore()
    const image = createSessionObjectUrl(new Blob(), sid)
    fetchMock.mockResolvedValueOnce(grant('foreign-token', deadline, id))
    await expect(renewSession()).rejects.toBeDefined()
    expect(getAccessToken()).toBeNull()
    expect(getCurrentUser()).toBeNull()
    expect(URL.revokeObjectURL).toHaveBeenCalledWith(image)
    expect(marker()).not.toMatch(/^active:/)
    expect(paths().slice(2)).toEqual(['/auth/refresh'])
})

it('does not fetch a foreign profile on a conflicting restore', async () => {
    mark('active:' + sid)
    fetchMock.mockResolvedValueOnce(grant('foreign-token', deadline, other))
    runtime = startSession(phase)
    await vi.advanceTimersByTimeAsync(0)
    expect(paths()).toEqual(['/auth/refresh'])
    expect(getAccessToken()).toBeNull()
    expect(getCurrentUser()).toBeNull()
})

it('clears local data on a rejected refresh without logging out the cookie owner', async () => {
    await restore()
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 401 }))
    await expect(renewSession()).rejects.toMatchObject({ status: 401 })
    expect(paths().slice(2)).toEqual(['/auth/refresh'])
    expect(getCurrentUser()).toBeNull()
    expect(getAccessToken()).toBeNull()
})

it.each([30_000, 60_000])('renews a %i ms token halfway through its lifetime without looping', async lifetime => {
    mark('active:' + sid)
    const short = async () => grant('short', deadline, sid, lifetime)
    fetchMock.mockImplementationOnce(short).mockResolvedValueOnce(Response.json(me)).mockImplementationOnce(short)
    runtime = startSession(phase)
    await vi.advanceTimersByTimeAsync(lifetime / 2 - 1)
    window.dispatchEvent(new Event('focus'))
    expect(renewalDue()).toBe(false)
    expect(paths()).toEqual(['/auth/refresh', '/users/me'])
    await vi.advanceTimersByTimeAsync(1)
    expect(paths()).toEqual(['/auth/refresh', '/users/me', '/auth/refresh'])
    expect(renewalDue()).toBe(false)
})

it('expires the final short token without rotating at the absolute deadline', async () => {
    mark('active:' + sid)
    fetchMock.mockResolvedValueOnce(grant('last', now + 30_000)).mockResolvedValueOnce(Response.json(me))
    runtime = startSession(phase)
    await vi.advanceTimersByTimeAsync(29_999)
    expect(getCurrentUser()).toEqual(me)
    await vi.advanceTimersByTimeAsync(1)
    expect(getAccessToken()).toBeNull()
    expect(getCurrentUser()).toBeNull()
    expect(paths()).toEqual(['/auth/refresh', '/users/me'])
})

it('keeps the access deadline across wake events when Web Locks are unavailable', async () => {
    await restore()
    locks(undefined)
    window.dispatchEvent(new Event('focus'))
    window.dispatchEvent(new Event('pageshow'))
    document.dispatchEvent(new Event('visibilitychange'))
    await vi.advanceTimersByTimeAsync(900_000)
    expect(getAccessToken()).toBeNull()
    expect(getCurrentUser()).toBeNull()
    expect(paths()).toEqual(['/auth/refresh', '/users/me'])
})

it('drops hidden private data at access expiry and restores only on return', async () => {
    await restore()
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
    document.dispatchEvent(new Event('visibilitychange'))
    await vi.advanceTimersByTimeAsync(900_000)
    expect(getCurrentUser()).toBeNull()
    expect(getAccessToken()).toBeNull()
    expect(fetchMock).toHaveBeenCalledTimes(2)
    fetchMock.mockResolvedValueOnce(grant('back', deadline + 60_000)).mockResolvedValueOnce(Response.json(me))
    hidden.mockReturnValue(false)
    document.dispatchEvent(new Event('visibilitychange'))
    await vi.advanceTimersByTimeAsync(0)
    expect(getAccessToken()).toBe('back')
    expect(getCurrentUser()).toEqual(me)
    vi.setSystemTime(deadline)
    window.dispatchEvent(new Event('focus'))
    expect(getAccessToken()).toBeNull()
    expect(getCurrentUser()).toBeNull()
})

it('ends restoration on refresh timeout and rejects a late response even after reload', async () => {
    mark('active:' + sid)
    let finish!: (response: Response) => void
    fetchMock.mockImplementationOnce(() => new Promise<Response>(resolve => { finish = resolve }))
    runtime = startSession(phase)
    await vi.advanceTimersByTimeAsync(14_999)
    expect(phase).toHaveBeenLastCalledWith('loading')
    await vi.advanceTimersByTimeAsync(1)
    expect(phase).toHaveBeenLastCalledWith('ready')
    expect(fetchMock.mock.calls[0][0].signal.aborted).toBe(true)
    expect(marker()).toBe('uncertain:active:' + sid)
    expect(getSignOutNotice()).toBe('renewal-uncertain')
    runtime.dispose()
    runtime = startSession(phase)
    finish(grant('late'))
    window.dispatchEvent(new Event('focus'))
    await vi.advanceTimersByTimeAsync(0)
    expect(getAccessToken()).toBeNull()
    expect(getCurrentUser()).toBeNull()
    expect(paths()).toEqual(['/auth/refresh'])
})

it('does not send refresh when the lock becomes available after timeout', async () => {
    let enter!: () => Promise<unknown>
    locks({ request: (_key: string, _options: LockOptions, run: () => Promise<unknown>) => {
        enter = run
        return new Promise(() => {})
    } })
    mark('active:' + sid)
    runtime = startSession(phase)
    await vi.advanceTimersByTimeAsync(15_000)
    expect(phase).toHaveBeenLastCalledWith('ready')
    await expect(enter()).rejects.toMatchObject({ name: 'AbortError' })
    expect(fetchMock).not.toHaveBeenCalled()
})

it('allows explicit profile retry after timeout without accepting late private data', async () => {
    mark('active:' + sid)
    let finish!: (response: Response) => void
    fetchMock.mockResolvedValueOnce(grant('valid'))
        .mockImplementationOnce(() => new Promise<Response>(resolve => { finish = resolve }))
    runtime = startSession(phase)
    await vi.advanceTimersByTimeAsync(15_000)
    expect(phase).toHaveBeenLastCalledWith('profile-error')
    expect(getCurrentUser()).toBeNull()
    fetchMock.mockResolvedValueOnce(Response.json(me))
    runtime.retry()
    await vi.advanceTimersByTimeAsync(0)
    finish(Response.json({ ...me, firstName: 'Late' }))
    await vi.advanceTimersByTimeAsync(0)
    expect(phase).toHaveBeenLastCalledWith('ready')
    expect(getCurrentUser()).toEqual(me)
    expect(paths()).toEqual(['/auth/refresh', '/users/me', '/users/me'])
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
    mark('active:' + sid)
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

it.each(['network', '503'])('blocks replacement until confirmed logout after %s and access expiry', async mode => {
    await restore()
    if (mode === 'network') fetchMock.mockRejectedValueOnce(new TypeError('offline'))
    else fetchMock.mockResolvedValueOnce(new Response(null, { status: 503 }))
    await expect(logout()).rejects.toBeDefined()
    await vi.advanceTimersByTimeAsync(900_000)
    window.dispatchEvent(new Event('focus'))
    expect(getAccessToken()).toBeNull()
    expect(getCurrentUser()).toBeNull()
    expect(getSignOutNotice()).toBe('logout-unconfirmed')
    await expect(login('b@example.test', 'password')).rejects.toBeInstanceOf(CoordinationError)
    await expect(login('b@example.test', 'password', sid)).rejects.toBeInstanceOf(CoordinationError)
    expect(marker()).toBe('logout:active:' + sid)
    expect(paths().slice(2)).toEqual(['/auth/logout'])
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }))
    await logout()
    expect(getAccessToken()).toBeNull()
    expect(paths().slice(2)).toEqual(['/auth/logout', '/auth/logout'])
    expect(fetchMock.mock.calls[3][0].credentials).toBe('include')
    expect(fetchMock.mock.calls[3][0].headers.get('X-Snowy-Session-Id')).toBe(sid)
    fetchMock.mockResolvedValueOnce(grant('new-account', deadline, other))
    await login('b@example.test', 'password')
    expect(getSessionId()).toBe(other)
})

it('retains the intended ID for explicit retry after rejected logout and reload', async () => {
    await restore()
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 401 }))
    await expect(logout()).rejects.toMatchObject({ status: 401 })
    expect(getAccessToken()).toBeNull()
    expect(getCurrentUser()).toBeNull()
    expect(getSignOutNotice()).toBe('logout-rejected')
    expect(marker()).toBe('logout:active:' + sid)
    runtime?.dispose()
    clearAccessToken()
    runtime = startSession(phase)
    expect(getSignOutNotice()).toBe('logout-unconfirmed')
    await expect(login('b@example.test', 'password', sid)).rejects.toBeInstanceOf(CoordinationError)
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }))
    await logout()
    expect(paths().slice(2)).toEqual(['/auth/logout', '/auth/logout'])
    for (const [request] of fetchMock.mock.calls.slice(2)) {
        expect(request.headers.get('X-Snowy-Session-Id')).toBe(sid)
    }
    expect(getSignOutNotice()).toBeNull()
})

it('allows explicit replacement only for the rejected ID and keeps the marker until login succeeds', async () => {
    await restore()
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 401 }))
    await expect(logout()).rejects.toMatchObject({ status: 401 })
    await expect(login('b@example.test', 'password')).rejects.toBeInstanceOf(CoordinationError)
    await expect(login('b@example.test', 'password', other)).rejects.toBeInstanceOf(CoordinationError)
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 401 }))
    await expect(login('b@example.test', 'wrong', sid)).rejects.toMatchObject({ status: 401 })
    expect(marker()).toBe('logout:active:' + sid)
    fetchMock.mockImplementationOnce(async () => {
        expect(marker()).toBe('logout:active:' + sid)
        return grant('new-account', deadline, other)
    })
    await login('b@example.test', 'password', sid)
    expect(marker()).toBe('active:' + other)
    expect(getSessionId()).toBe(other)
    expect(paths().slice(2)).toEqual(['/auth/logout', '/auth/login', '/auth/login'])
})

it('withdraws the replacement choice if a retry has an unknown outcome', async () => {
    await restore()
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 401 }))
    await expect(logout()).rejects.toMatchObject({ status: 401 })
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 503 }))
    await expect(logout()).rejects.toMatchObject({ status: 503 })
    expect(getSignOutNotice()).toBe('logout-unconfirmed')
    await expect(login('b@example.test', 'password', sid)).rejects.toBeInstanceOf(CoordinationError)
    expect(marker()).toBe('logout:active:' + sid)
    expect(paths().slice(2)).toEqual(['/auth/logout', '/auth/logout'])
})

it('keeps logout retry when access expires during a stalled logout', async () => {
    await restore()
    let finish!: (response: Response) => void
    fetchMock.mockImplementationOnce(() => new Promise<Response>(resolve => { finish = resolve }))
    const pending = logout()
    await vi.advanceTimersByTimeAsync(0)
    window.dispatchEvent(new Event('focus'))
    document.dispatchEvent(new Event('visibilitychange'))
    await vi.advanceTimersByTimeAsync(900_000)
    window.dispatchEvent(new Event('pageshow'))
    expect(getAccessToken()).toBeNull()
    expect(getCurrentUser()).toBeNull()
    expect(getSignOutNotice()).toBe('logout-unconfirmed')
    finish(new Response(null, { status: 503 }))
    await expect(pending).rejects.toMatchObject({ status: 503 })
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }))
    await logout()
    expect(getSignOutNotice()).toBeNull()
    expect(paths().slice(2)).toEqual(['/auth/logout', '/auth/logout'])
})

it('blocks login from the shared marker before storage notification and unlocks after another tab confirms', async () => {
    runtime = startSession(phase)
    mark('logout:active:' + sid)
    await expect(login('b@example.test', 'password')).rejects.toBeInstanceOf(CoordinationError)
    window.dispatchEvent(new StorageEvent('storage', { key: 'snowy.session.v1' }))
    expect(getSignOutNotice()).toBe('logout-unconfirmed')
    mark('out:confirmed')
    window.dispatchEvent(new StorageEvent('storage', { key: 'snowy.session.v1' }))
    expect(getSignOutNotice()).toBeNull()
    expect(fetchMock).not.toHaveBeenCalled()
})

it('does not confirm a late logout or retry it against a different pending session', async () => {
    await restore()
    fetchMock.mockImplementationOnce(async () => {
        mark('logout:active:' + other)
        return new Response(null, { status: 204 })
    })
    await expect(logout()).rejects.toBeInstanceOf(CoordinationError)
    expect(getSignOutNotice()).toBe('logout-unconfirmed')
    expect(getCurrentUser()).toBeNull()
    await expect(logout()).rejects.toBeInstanceOf(CoordinationError)
    expect(paths().slice(2)).toEqual(['/auth/logout'])
    expect(marker()).toBe('logout:active:' + other)
})

it('discards a late refresh after another tab switches accounts', async () => {
    await restore()
    fetchMock.mockImplementationOnce(async () => {
        mark('active:' + other)
        window.dispatchEvent(new StorageEvent('storage', { key: 'snowy.session.v1' }))
        return grant('late')
    }).mockResolvedValueOnce(grant('new-account', deadline, other))
        .mockResolvedValueOnce(Response.json({ ...me, id: 2 }))
    await expect(renewSession()).rejects.toBeDefined()
    await vi.advanceTimersByTimeAsync(0)
    expect(getSessionId()).toBe(other)
    expect(getAccessToken()).toBe('new-account')
    expect(getCurrentUser()?.id).toBe(2)
    expect(marker()).toBe('active:' + other)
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

// Model one readwrite transaction at a time, including rollback of a failed delete.
function fallbackDatabase() {
    locks(undefined)
    const changes: string[] = []
    const state = {
        claim: undefined as { owner: string; phase?: string } | boolean | undefined,
        connections: 0,
        version: 1,
        disconnect: () => {},
        delayedUpgrade: () => {},
        beforeUpgrade: () => {},
        failures: 0,
        reads: 0,
        changes,
        owners: [] as string[],
        diagnostic: vi.spyOn(console, 'error').mockImplementation(() => {}),
    }
    function connect() {
        state.connections++
        let closed = false
        const database = {
            version: state.version,
            onclose: () => {},
            close: () => {
                if (!closed) state.connections--
                closed = true
            },
            transaction,
        }
        state.disconnect = () => {
            database.close()
            database.onclose()
        }
        return database
    }

    function transaction() {
        let conflict = false
        let reading = false
        let remove = false
        const read = { result: state.claim, onsuccess: () => {} }
        const store = {
            add: (claim: { owner: string }) => {
                if (state.claim !== undefined) {
                    conflict = true
                    return
                }
                state.claim = { ...claim }
                state.owners.push(claim.owner)
                changes.push('claim')
            },
            get: () => {
                reading = true
                return read
            },
            put: (claim: { owner: string }) => { state.claim = { ...claim } },
            delete: () => { state.reads++; remove = true },
        }
        const tx = {
            objectStore: () => store, oncomplete: () => {}, onabort: () => {},
            error: new DOMException('', 'AbortError'),
        }
        void Promise.resolve().then(() => {
            if (conflict) {
                tx.error = new DOMException('', 'ConstraintError')
                return tx.onabort()
            }
            if (reading) read.onsuccess()
            if (remove) {
                if (state.failures > 0) {
                    state.failures--
                    return tx.onabort()
                }
                state.claim = undefined
                changes.push('release')
            }
            tx.oncomplete()
        })
        return tx
    }
    vi.stubGlobal('indexedDB', { open: (_key: string, version?: number) => {
        const read = { result: state.claim, onsuccess: () => {} }
        let aborted = false
        let remove = false
        const open = {
            result: undefined as ReturnType<typeof connect> | undefined,
            onsuccess: () => {}, onerror: () => {}, onblocked: () => {},
            onupgradeneeded: (() => {}) as (event: { oldVersion: number }) => void,
            transaction: {
                abort: () => { aborted = true },
                objectStore: () => ({ get: () => read, delete: () => { remove = true } }),
            },
        }
        const complete = () => {
            if (version && version > state.version) {
                state.beforeUpgrade()
                read.result = state.claim
                open.onupgradeneeded({ oldVersion: state.version })
                if (!aborted) read.onsuccess()
                if (aborted) return open.onerror()
                if (remove) state.claim = undefined
                state.version = version
            }
            open.result = connect()
            open.onsuccess()
        }
        void Promise.resolve().then(() => {
            if (version && state.connections) {
                state.delayedUpgrade = complete
                open.onblocked()
            } else complete()
        })
        return open
    } })
    return state
}

it.each(['ready', 'finished'])('explicitly recovers an abandoned %s claim without touching pending logout', async phase => {
    const db = fallbackDatabase()
    db.claim = { owner: 'abandoned', phase }
    mark('logout:active:' + sid)
    runtime = startSession(vi.fn())
    await recoverAbandonedClaim()
    expect(getLockNotice()).toBe('recovered')
    expect(db.claim).toBeUndefined()
    expect(db.connections).toBe(0)
    expect(marker()).toBe('logout:active:' + sid)
    expect(getSignOutNotice()).toBe('logout-unconfirmed')
    expect(fetchMock).not.toHaveBeenCalled()
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }))
    await logout()
    expect(paths()).toEqual(['/auth/logout'])
    expect(fetchMock.mock.calls[0][0].headers.get('X-Snowy-Session-Id')).toBe(sid)
})

it('leaves legacy and uncertain claims untouched even without open connections', async () => {
    const db = fallbackDatabase()
    mark('uncertain:active:' + sid)
    for (const claim of [true, { owner: 'legacy' }, { owner: 'lost', phase: 'sending' }]) {
        db.claim = claim
        await expect(recoverAbandonedClaim()).rejects.toBeInstanceOf(CoordinationError)
        expect(getLockNotice()).toBe('unsafe')
        expect(db.claim).toBe(claim)
    }
    expect(db.version).toBe(1)
    expect(marker()).toBe('uncertain:active:' + sid)
    expect(fetchMock).not.toHaveBeenCalled()
})

it('keeps the active connection open and cancels a blocked upgrade even after the owner leaves', async () => {
    const db = fallbackDatabase()
    await exclusive(async () => {
        const owner = db.claim
        await expect(recoverAbandonedClaim()).rejects.toBeInstanceOf(CoordinationError)
        expect(getLockNotice()).toBe('blocked')
        expect(db.connections).toBe(1)
        expect(db.claim).toBe(owner)
    })
    expect(db.connections).toBe(0)
    db.claim = { owner: 'replacement', phase: 'ready' }
    db.delayedUpgrade()
    expect(getLockNotice()).toBe('blocked')
    expect(db.version).toBe(1)
    expect(db.claim).toEqual({ owner: 'replacement', phase: 'ready' })
})

it('rechecks the snapshot in the exclusive upgrade transaction', async () => {
    const db = fallbackDatabase()
    db.claim = { owner: 'old', phase: 'finished' }
    db.beforeUpgrade = () => { db.claim = { owner: 'replacement', phase: 'finished' } }
    await expect(recoverAbandonedClaim()).rejects.toBeInstanceOf(CoordinationError)
    expect(db.claim).toEqual({ owner: 'replacement', phase: 'finished' })
    expect(db.version).toBe(1)
})

it('rejects a late login response after forced disconnect and never replays it', async () => {
    const db = fallbackDatabase()
    let finish!: (response: Response) => void
    fetchMock.mockImplementationOnce(() => new Promise<Response>(resolve => { finish = resolve }))
    const result = login('a@example.test', 'password')
    await vi.advanceTimersByTimeAsync(0)
    expect(db.connections).toBe(1)
    expect(db.claim).toMatchObject({ phase: 'sending' })
    db.disconnect()
    await expect(result).rejects.toBeInstanceOf(CoordinationError)
    expect(fetchMock.mock.calls[0][0].signal.aborted).toBe(true)
    finish(grant('late'))
    await vi.advanceTimersByTimeAsync(0)
    expect(getAccessToken()).toBeNull()
    expect(marker()).toMatch(/^uncertain:/)
    await expect(recoverAbandonedClaim()).rejects.toBeInstanceOf(CoordinationError)
    expect(paths()).toEqual(['/auth/login'])
})

it('does not install a login response after another owner replaces the claim', async () => {
    const db = fallbackDatabase()
    fetchMock.mockImplementationOnce(async () => {
        db.claim = { owner: 'replacement', phase: 'ready' }
        return grant('late')
    })
    await expect(login('a@example.test', 'password')).rejects.toBeInstanceOf(CoordinationError)
    expect(getAccessToken()).toBeNull()
    expect(marker()).toMatch(/^uncertain:/)
    expect(db.claim).toEqual({ owner: 'replacement', phase: 'ready' })
})

it('never confirms logout after losing the claim, even with a late 204', async () => {
    const db = fallbackDatabase()
    fetchMock.mockResolvedValueOnce(grant('local'))
    await login('a@example.test', 'password')
    fetchMock.mockImplementationOnce(async () => {
        db.disconnect()
        return new Response(null, { status: 204 })
    })
    await expect(logout()).rejects.toBeInstanceOf(CoordinationError)
    expect(getSignOutNotice()).toBe('logout-unconfirmed')
    expect(marker()).toBe('logout:active:' + sid)
    expect(paths()).toEqual(['/auth/login', '/auth/logout'])
})

it('uses separate IndexedDB claims and releases, never refreshes without Web Locks', async () => {
    const { changes, owners } = fallbackDatabase()
    runtime = startSession(phase)
    fetchMock.mockImplementationOnce(async () => {
        changes.push('login')
        return grant('local')
    })
    await login('a@example.test', 'password')
    expect(changes).toEqual(['claim', 'login', 'release'])
    expect(owners[0]).not.toBe(sid)
    await vi.advanceTimersByTimeAsync(900_000)
    expect(getAccessToken()).toBeNull()
    expect(paths()).toEqual(['/auth/login'])
})

it('offers local recovery for blocked login and logout without sending either request', async () => {
    const db = fallbackDatabase()
    db.claim = { owner: 'abandoned', phase: 'finished' }
    await expect(login('a@example.test', 'password')).rejects.toBeInstanceOf(CoordinationError)
    expect(getLockNotice()).toBe('busy')
    await recoverAbandonedClaim()
    expect(fetchMock).not.toHaveBeenCalled()

    fetchMock.mockResolvedValueOnce(grant('local'))
    await login('a@example.test', 'password')
    expect(getLockNotice()).toBeNull()
    db.claim = { owner: 'another', phase: 'ready' }
    await expect(logout()).rejects.toBeInstanceOf(CoordinationError)
    expect(getLockNotice()).toBe('busy')
    await recoverAbandonedClaim()
    expect(marker()).toBe('active:' + sid)
    expect(getAccessToken()).toBe('local')
    expect(paths()).toEqual(['/auth/login'])
})

it('distinguishes a lock already released elsewhere from a successful recovery', async () => {
    fallbackDatabase()
    await expect(recoverAbandonedClaim()).rejects.toBeInstanceOf(CoordinationError)
    expect(getLockNotice()).toBe('missing')
    expect(fetchMock).not.toHaveBeenCalled()
})

it('does not replace legacy or active claims and assigns a new owner to every operation', async () => {
    const db = fallbackDatabase()
    db.claim = true
    const operation = vi.fn(async () => 'ok')
    await expect(exclusive(operation)).rejects.toBeInstanceOf(CoordinationError)
    expect(db.claim).toBe(true)
    db.claim = undefined
    await exclusive(async () => {
        const owner = db.claim
        await expect(exclusive(operation)).rejects.toBeInstanceOf(CoordinationError)
        expect(db.claim).toBe(owner)
    })
    expect(operation).not.toHaveBeenCalled()
    await exclusive(operation)
    expect(new Set(db.owners).size).toBe(2)
    expect(db.claim).toBeUndefined()
})

it('retries only release after 100 ms and waits for completion', async () => {
    const db = fallbackDatabase()
    db.failures = 1
    const completed = vi.fn()
    fetchMock.mockResolvedValueOnce(grant('local'))
    const result = login('a@example.test', 'password').then(completed)
    await vi.advanceTimersByTimeAsync(99)
    expect(db.reads).toBe(1)
    expect(completed).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    await result
    expect(db.reads).toBe(2)
    expect(db.claim).toBeUndefined()
    expect(getLockReleaseError()).toBeNull()
    expect(paths()).toEqual(['/auth/login'])
})

it.each([true, { owner: 'new-owner' }])('never removes a replacement claim during delayed release (%s)', async claim => {
    const db = fallbackDatabase()
    db.failures = 1
    const result = exclusive(async () => 'accepted')
    await vi.advanceTimersByTimeAsync(99)
    db.claim = claim
    await vi.advanceTimersByTimeAsync(1)
    await expect(result).resolves.toBe('accepted')
    expect(db.claim).toBe(claim)
    expect(getLockReleaseError()).toBeInstanceOf(CoordinationError)
    expect(db.diagnostic).toHaveBeenCalledOnce()
})

it('keeps accepted login available for profile loading after both release attempts fail', async () => {
    const db = fallbackDatabase()
    db.failures = 3
    fetchMock.mockResolvedValueOnce(grant('local')).mockResolvedValueOnce(Response.json(me))
    const result = login('a@example.test', 'password')
    await vi.advanceTimersByTimeAsync(200)
    await expect(result).resolves.toMatchObject({ sessionId: sid })
    expect(db.reads).toBe(2)
    expect(getLockReleaseError()).toBeInstanceOf(CoordinationError)
    expect(db.diagnostic).toHaveBeenCalledOnce()
    expect(await fetchCurrentUser()).toEqual(me)
    expect(getLockNotice()).toBe('release')
    expect(paths()).toEqual(['/auth/login', '/users/me'])
})

it('retains the original login failure when cleanup fails', async () => {
    const db = fallbackDatabase()
    db.failures = 2
    const failure = new TypeError('offline')
    fetchMock.mockRejectedValueOnce(failure)
    const result = expect(login('a@example.test', 'password')).rejects.toBe(failure)
    await vi.advanceTimersByTimeAsync(100)
    await result
    expect(getLockReleaseError()).toBeInstanceOf(CoordinationError)
    expect(paths()).toEqual(['/auth/login'])
})

it.each([204, 503])('preserves logout status %s independently of failed release', async status => {
    const db = fallbackDatabase()
    fetchMock.mockResolvedValueOnce(grant('local'))
    await login('a@example.test', 'password')
    db.failures = 2
    fetchMock.mockResolvedValueOnce(new Response(null, { status }))
    const operation = logout()
    const result = status === 204
        ? expect(operation).resolves.toBeUndefined()
        : expect(operation).rejects.toMatchObject({ status })
    await vi.advanceTimersByTimeAsync(100)
    await result
    expect(getLockReleaseError()).toBeInstanceOf(CoordinationError)
    expect(paths()).toEqual(['/auth/login', '/auth/logout'])
    expect(getAccessToken()).toBeNull()
    if (status === 204) {
        expect(marker()).toMatch(/^out:/)
        expect(getSignOutNotice()).toBeNull()
    } else {
        expect(marker()).toBe('logout:active:' + sid)
        expect(getSignOutNotice()).toBe('logout-unconfirmed')
        await expect(logout()).rejects.toBeInstanceOf(CoordinationError)
        expect(marker()).toBe('logout:active:' + sid)
        expect(paths()).toEqual(['/auth/login', '/auth/logout'])
    }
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
