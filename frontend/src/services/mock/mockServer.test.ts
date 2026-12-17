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
        headers: { 'Content-Type': 'application/json' },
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
