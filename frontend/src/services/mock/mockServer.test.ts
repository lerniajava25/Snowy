import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const email = 'user@example.com'
const minute = 60_000
let now: number
let handleRequest: typeof import('./mockServer').handleMockRequest

beforeEach(async () => {
    vi.resetModules()
    vi.stubEnv('VITE_MOCK_API_ERROR_RATE', '0')
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    now = Date.UTC(2026, 0, 1)
    vi.spyOn(Date, 'now').mockImplementation(() => now)
    handleRequest = (await import('./mockServer')).handleMockRequest
})

afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
})

async function send(path: string, init: RequestInit) {
    const response = handleRequest(new Request('http://localhost/api/v1' + path, init))
    // Skip simulated transport latency without advancing the login clock.
    await vi.runOnlyPendingTimersAsync()
    return response
}

function login(address = email, password = 'wrong') {
    return send('/auth/login', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'X-Snowy-CSRF': '1', Origin: window.location.origin },
        body: JSON.stringify({ email: address, password }),
    })
}

async function rejected(response: Response) {
    expect(response.status).toBe(401)
    expect(response.headers.has('Retry-After')).toBe(false)
    expect(await response.json()).toMatchObject({ code: 'INVALID_CREDENTIALS' })
}

async function blocked(response: Response, seconds: number) {
    expect(response.status).toBe(429)
    expect(response.headers.get('Retry-After')).toBe(String(seconds))
    expect(response.headers.get('Content-Type')).toBe('application/problem+json')
    expect(await response.json()).toEqual({
        type: 'about:blank',
        title: 'Too Many Requests',
        status: 429,
        code: 'RATE_LIMITED',
        instance: '/api/v1/auth/login',
        detail: 'För många inloggningsförsök. Försök igen senare.',
    })
}

describe('mock login rate limit', () => {
    it('blocks from the third failure, rounds up and never extends the block', async () => {
        await rejected(await login(' USER@Example.com '))
        now += 8 * minute
        await rejected(await login())
        now += 6 * minute
        await blocked(await login(), 900)
        now += minute + 500
        await blocked(await login(email, 'root'), 840)
        expect((await login('admin@example.com', 'root')).status).toBe(200)
        now += 14 * minute - 501
        await blocked(await login(), 1)
        now += 1
        await rejected(await login())
        await rejected(await login())
        await blocked(await login(), 900)
    })

    it('expires the observation window exactly 15 minutes after the first failure', async () => {
        await rejected(await login())
        now += 15 * minute - 1
        await rejected(await login())
        now += 1
        await rejected(await login())
        await rejected(await login())
        await blocked(await login(), 900)
    })

    it('clears both failures on success and keeps the existing session during a later block', async () => {
        await rejected(await login())
        await rejected(await login())
        const success = await login(email, 'root')
        expect(success.status).toBe(200)
        const { accessToken } = await success.json()
        await rejected(await login())
        await rejected(await login())
        await blocked(await login(), 900)
        const profile = await send('/users/me', { headers: { Authorization: 'Bearer ' + accessToken } })
        expect(profile.status).toBe(200)
    })

    it.each(['unknown@example.com', 'erik.holm@example.com', 'anna.berg@example.com'])(
        'treats unknown, inactive and deleted users alike (%s)',
        async (address) => {
            if (address === 'anna.berg@example.com') {
                const { accessToken } = await (await login('admin@example.com', 'root')).json()
                const deleted = await send('/users/10', {
                    method: 'DELETE',
                    headers: { Authorization: 'Bearer ' + accessToken },
                })
                expect(deleted.status).toBe(204)
            }
            await rejected(await login(address, 'root'))
            await rejected(await login(address, 'root'))
            await blocked(await login(address, 'root'), 900)
        },
    )

    it('does not count validation errors or simulated server failures', async () => {
        vi.resetModules()
        vi.stubEnv('VITE_MOCK_API_ERROR_RATE', '0.5')
        handleRequest = (await import('./mockServer')).handleMockRequest
        const random = vi.spyOn(Math, 'random').mockReturnValue(0.9)
        await rejected(await login())
        expect((await login(email, '')).status).toBe(400)
        expect((await login(email, 'a'.repeat(73))).status).toBe(400)
        random.mockReturnValue(0.1)
        expect((await login()).status).toBe(503)
        random.mockReturnValue(0.9)
        await rejected(await login())
        await blocked(await login(), 900)
    })
})

type Client = typeof handleRequest

function authRequest(path: string, body?: object) {
    return new Request('http://localhost/api/v1/auth/' + path, {
        method: 'POST',
        credentials: 'include',
        headers: { Origin: window.location.origin, 'X-Snowy-CSRF': '1', 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
    })
}

function sessionRequest(path: 'refresh' | 'logout', id: string) {
    const request = authRequest(path)
    request.headers.set('X-Snowy-Session-Id', id)
    return request
}

async function deliver(client: Client, request: Request) {
    const response = client(request)
    await vi.runOnlyPendingTimersAsync()
    return response
}

async function signIn(client: Client, address = email) {
    const result = await deliver(client, authRequest('login', { email: address, password: 'root' }))
    expect(result.status).toBe(200)
    expect(result.headers.get('Cache-Control')).toBe('no-store')
    const body = await result.json()
    expect(Object.keys(body).sort()).toEqual(['accessToken', 'expiresAt', 'sessionExpiresAt', 'sessionId', 'tokenType'])
    expect(body.sessionId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i)
    expect(body.tokenType).toBe('Bearer')
    return body
}

function authorized(token: string, path = '/users/me', method = 'GET', body?: object) {
    return send(path, {
        method,
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
    })
}

async function denied(response: Response) {
    expect(response.status).toBe(401)
    expect(response.headers.has('WWW-Authenticate')).toBe(false)
    expect(response.headers.has('Set-Cookie')).toBe(false)
    expect(await response.json()).toMatchObject({ code: 'UNAUTHENTICATED' })
}

describe('mock browser sessions', () => {
    it('rejects missing, malformed and repeated session headers without consuming the cookie', async () => {
        const { sessionId } = await signIn(handleRequest)
        for (const action of ['refresh', 'logout'] as const) {
            const duplicate = sessionRequest(action, sessionId)
            duplicate.headers.append('X-Snowy-Session-Id', sessionId)
            for (const request of [authRequest(action), sessionRequest(action, '1-2-3-4-5'), duplicate]) {
                const response = await deliver(handleRequest, request)
                expect(response.status).toBe(400)
                expect(await response.json()).toMatchObject({ code: 'VALIDATION_FAILED' })
            }
        }
        const response = await deliver(handleRequest, sessionRequest('refresh', sessionId))
        expect(response.status).toBe(200)
        expect((await response.json()).sessionId).toBe(sessionId)
    })

    it.each([email, 'admin@example.com'])('keeps both sessions intact after a cookie conflict with %s', async address => {
        const second = (await import('./mockServer')).createMockClient()
        const a = await signIn(handleRequest)
        const b = await signIn(second, address)
        expect(a.sessionId).not.toBe(b.sessionId)
        for (const action of ['refresh', 'logout'] as const) {
            await denied(await deliver(second, sessionRequest(action, a.sessionId)))
        }
        for (const [client, grant] of [[handleRequest, a], [second, b]] as const) {
            expect((await authorized(grant.accessToken)).status).toBe(200)
            const response = await deliver(client, sessionRequest('refresh', grant.sessionId))
            expect(response.status).toBe(200)
            expect((await response.json()).sessionId).toBe(grant.sessionId)
        }
    })

    it('rejects the previous account after a new login replaces the same client cookie', async () => {
        const a = await signIn(handleRequest)
        const b = await signIn(handleRequest, 'admin@example.com')
        await denied(await deliver(handleRequest, sessionRequest('refresh', a.sessionId)))
        await denied(await deliver(handleRequest, sessionRequest('logout', a.sessionId)))
        expect((await authorized(a.accessToken)).status).toBe(200)
        expect((await deliver(handleRequest, sessionRequest('refresh', b.sessionId))).status).toBe(200)
    })

    it('requires a known cookie even when the expected ID is valid', async () => {
        const second = (await import('./mockServer')).createMockClient()
        const first = await signIn(handleRequest)
        for (const action of ['refresh', 'logout'] as const) {
            await denied(await deliver(second, sessionRequest(action, first.sessionId)))
        }
        expect((await authorized(first.accessToken)).status).toBe(200)
        now += 120 * 60 * minute
        await signIn(second) // Issuance prunes expired sessions, leaving the first jar with an unknown cookie.
        await denied(await deliver(handleRequest, sessionRequest('logout', first.sessionId)))
    })

    it('revokes only the spent cookie owner on replay with another valid session ID', async () => {
        const second = (await import('./mockServer')).createMockClient()
        const a = await signIn(handleRequest)
        const b = await signIn(second)
        // Both requests capture the same cookie before the first rotation completes.
        const rotation = second(sessionRequest('refresh', b.sessionId))
        const replay = second(sessionRequest('refresh', a.sessionId))
        await vi.runOnlyPendingTimersAsync()
        const next = await rotation
        expect(next.status).toBe(200)
        await denied(await replay)
        expect((await authorized((await next.json()).accessToken)).status).toBe(401)
        expect((await authorized(a.accessToken)).status).toBe(200)
        expect((await deliver(second, sessionRequest('logout', b.sessionId))).status).toBe(204)
    })

    it('caps access at 15 minutes and rotation at the original 120-hour deadline', async () => {
        const first = await signIn(handleRequest)
        const deadline = now + 120 * 60 * minute
        expect(Date.parse(first.expiresAt)).toBe(now + 15 * minute)
        expect(Date.parse(first.sessionExpiresAt)).toBe(deadline)
        now += 15 * minute
        expect((await authorized(first.accessToken)).status).toBe(401)
        now = deadline - minute
        const next = await (await deliver(handleRequest, sessionRequest('refresh', first.sessionId))).json()
        expect(next.sessionId).toBe(first.sessionId)
        expect(next.accessToken).not.toBe(first.accessToken)
        expect(next.expiresAt).toBe(first.sessionExpiresAt)
        expect(next.sessionExpiresAt).toBe(first.sessionExpiresAt)
        expect((await authorized(next.accessToken)).status).toBe(200)
        now = deadline
        const protectedResponse = await authorized(next.accessToken)
        expect(protectedResponse.status).toBe(401)
        expect(protectedResponse.headers.get('WWW-Authenticate')).toBe('Bearer')
        const refreshResponse = await deliver(handleRequest, sessionRequest('refresh', first.sessionId))
        expect(refreshResponse.status).toBe(401)
        expect(refreshResponse.headers.has('WWW-Authenticate')).toBe(false)
        expect(await refreshResponse.json()).toMatchObject({
            code: 'UNAUTHENTICATED',
            detail: 'Du behöver logga in.',
        })
    })

    it('revokes the successor when two requests present the same cookie', async () => {
        const first = await signIn(handleRequest)
        const calls = [
            handleRequest(sessionRequest('refresh', first.sessionId)),
            handleRequest(sessionRequest('refresh', first.sessionId)),
        ]
        await vi.runOnlyPendingTimersAsync()
        const responses = await Promise.all(calls)
        expect(responses.map(r => r.status).sort()).toEqual([200, 401])
        const next = await responses.find(r => r.ok)!.json()
        expect((await authorized(first.accessToken)).status).toBe(401)
        expect((await authorized(next.accessToken)).status).toBe(401)
        expect((await deliver(handleRequest, sessionRequest('refresh', first.sessionId))).status).toBe(401)
    })

    it('requires trusted Origin, CSRF header and cookie credentials, and logs out only one client', async () => {
        const second = (await import('./mockServer')).createMockClient()
        const first = await signIn(handleRequest)
        const other = await signIn(second)
        const invalid = sessionRequest('logout', first.sessionId)
        invalid.headers.delete('X-Snowy-CSRF')
        expect((await deliver(handleRequest, invalid)).status).toBe(403)
        const foreign = sessionRequest('refresh', first.sessionId)
        foreign.headers.set('Origin', 'https://other.invalid')
        expect((await deliver(handleRequest, foreign)).status).toBe(403)
        const noCookie = new Request(sessionRequest('refresh', first.sessionId), { credentials: 'omit' })
        expect((await deliver(handleRequest, noCookie)).status).toBe(401)
        expect((await authorized(first.accessToken)).status).toBe(200)
        expect((await deliver(handleRequest, sessionRequest('logout', first.sessionId))).status).toBe(204)
        await denied(await deliver(handleRequest, sessionRequest('logout', first.sessionId)))
        expect((await authorized(first.accessToken)).status).toBe(401)
        expect((await deliver(handleRequest, sessionRequest('refresh', first.sessionId))).status).toBe(401)
        expect((await authorized(other.accessToken)).status).toBe(200)
        expect((await deliver(second, sessionRequest('refresh', other.sessionId))).status).toBe(200)
    })

    it('keeps only the calling session after changing the password', async () => {
        const second = (await import('./mockServer')).createMockClient()
        const first = await signIn(handleRequest)
        const other = await signIn(second)
        now += minute
        const changed = await authorized(first.accessToken, '/users/me/password', 'PUT', {
            currentPassword: 'root', newPassword: 'new-password',
        })
        expect(changed.status).toBe(204)
        expect((await authorized(other.accessToken)).status).toBe(401)
        expect((await deliver(second, sessionRequest('refresh', other.sessionId))).status).toBe(401)
        expect((await authorized(first.accessToken)).status).toBe(200)
        const next = await (await deliver(handleRequest, sessionRequest('refresh', first.sessionId))).json()
        expect(next.sessionExpiresAt).toBe(first.sessionExpiresAt)
        await rejected(await login(email, 'root'))
        expect((await login(email, 'new-password')).status).toBe(200)
    })

    it('keeps sessions on role changes but invalidates all on disable and soft delete', async () => {
        const { createMockClient } = await import('./mockServer')
        const admin = await signIn(createMockClient(), 'admin@example.com')
        const second = createMockClient()
        const first = await signIn(handleRequest)
        const other = await signIn(second)
        const patch = (body: object) => authorized(admin.accessToken, '/users/7', 'PATCH', body)
        expect((await patch({ role: 'AGENT' })).status).toBe(200)
        expect(await (await authorized(first.accessToken)).json()).toMatchObject({ role: 'AGENT' })
        expect((await authorized(other.accessToken, '/users')).status).toBe(403)
        expect((await patch({ enabled: false })).status).toBe(200)
        expect((await patch({ enabled: true })).status).toBe(200)
        for (const token of [first.accessToken, other.accessToken]) {
            expect((await authorized(token)).status).toBe(401)
        }
        for (const [client, grant] of [[handleRequest, first], [second, other]] as const) {
            expect((await deliver(client, sessionRequest('refresh', grant.sessionId))).status).toBe(401)
        }
        const fresh = await signIn(handleRequest)
        const freshOther = await signIn(second)
        expect((await authorized(admin.accessToken, '/users/7', 'DELETE')).status).toBe(204)
        expect((await authorized(fresh.accessToken)).status).toBe(401)
        expect((await deliver(second, sessionRequest('refresh', freshOther.sessionId))).status).toBe(401)
    })
})

it('uses the frontend client for mock login, automatic renewal and confirmed logout', async () => {
    vi.stubEnv('VITE_USE_MOCK_API', 'true')
    vi.stubEnv('VITE_API_URL', 'http://localhost')
    const api = await import('../api')
    const session = await import('../../auth/session')
    const storage = vi.spyOn(Storage.prototype, 'setItem')
    // Dynamic mock imports may settle after the first timer tick.
    async function complete<T>(operation: Promise<T>) {
        let settled = false
        const result = operation.finally(() => { settled = true })
        for (let tick = 0; !settled && tick < 20; tick++) await vi.advanceTimersByTimeAsync(500)
        return result
    }

    const initial = await complete(api.login(email, 'root'))
    const id = session.getSessionId()
    expect(id).toBe(initial.sessionId)
    now += 15 * minute
    expect((await complete(api.sendAuthorized('/users/me'))).status).toBe(200)
    expect(session.getAccessToken()).not.toBe(initial.accessToken)
    expect(session.getSessionId()).toBe(id)
    await complete(api.logout())
    expect(session.getAccessToken()).toBeNull()
    expect(storage).not.toHaveBeenCalled()
    expect((await deliver(handleRequest, sessionRequest('refresh', initial.sessionId))).status).toBe(401)
})

describe('mock profile pictures', () => {
    async function signIn(address: string) {
        const { accessToken } = await (await login(address, 'root')).json()
        return { Authorization: 'Bearer ' + accessToken }
    }

    it('shows a picture to administrators only, and answers alike when there is none', async () => {
        const user = await signIn(email)
        const admin = await signIn('admin@example.com')
        const body = new FormData()
        // The mock only checks the PNG signature.
        body.append('image', new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], 'me.png', { type: 'image/png' }))
        const upload = new Request('http://localhost/api/v1/users/me/avatar', { method: 'PUT', headers: user, body })
        // Node cannot read a multipart body made of jsdom files, so the form is handed over as it is.
        upload.formData = async () => body
        const uploaded = handleRequest(upload)
        await vi.runOnlyPendingTimersAsync()
        expect((await uploaded).status).toBe(200)

        expect((await send('/users/7/avatar', { headers: admin })).status).toBe(200)
        expect(await (await send('/users/7', { headers: admin })).json()).toMatchObject({
            avatarUpdatedAt: '2026-01-01T00:00:00Z',
        })
        expect((await send('/users/9/avatar', { headers: user })).status).toBe(403)
        // No picture, another municipality, and nobody.
        for (const id of [8, 31, 999]) {
            const missing = await send(`/users/${id}/avatar`, { headers: admin })
            expect(missing.status).toBe(404)
            expect(await missing.json()).toMatchObject({ code: 'RESOURCE_NOT_FOUND' })
        }
    })
})
