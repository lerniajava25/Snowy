import { beforeEach, describe, expect, it, vi } from 'vitest'
import { clearAccessToken, getAccessToken, getSessionId, getSignOutNotice, setAccessToken } from '../auth/session'
import {
    ApiError,
    checkBackendHealth,
    createSessionObjectUrl,
    login,
    readJson,
    revokeObjectUrl,
    sendAuthorized,
    toApiError,
} from './api'

// Read when api.ts loads: a local .env may turn on the mock API, and Request needs an absolute URL outside a browser.
vi.hoisted(() => {
    vi.stubEnv('VITE_API_URL', 'http://localhost:8080')
    vi.stubEnv('VITE_USE_MOCK_API', 'false')
})

const fetchMock = vi.fn<(request: Request) => Promise<Response>>()
vi.stubGlobal('fetch', fetchMock)
Object.defineProperty(navigator, 'locks', {
    configurable: true,
    value: { request: (_key: string, _options: LockOptions, run: () => Promise<unknown>) => run() },
})

function problem(status: number, body: unknown): Response {
    return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/problem+json' } })
}

// The error a promise is rejected with, so several of its fields can be checked.
async function errorFrom(promise: Promise<unknown>): Promise<ApiError> {
    const error: unknown = await promise.then(
        () => null,
        (reason: unknown) => reason,
    )
    expect(error).toBeInstanceOf(ApiError)
    return error as ApiError
}

beforeEach(() => {
    vi.clearAllMocks()
    fetchMock.mockReset()
})

describe('sendAuthorized', () => {
    it('sends the request with the bearer token and keeps the other headers', async () => {
        setAccessToken('my-token')
        fetchMock.mockResolvedValue(new Response('{}'))

        await sendAuthorized('/reports', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })

        expect(fetchMock).toHaveBeenCalledTimes(1)
        const request = fetchMock.mock.calls[0][0]
        expect(request.url).toBe('http://localhost:8080/api/v1/reports')
        expect(request.method).toBe('POST')
        expect(request.headers.get('Authorization')).toBe('Bearer my-token')
        expect(request.headers.get('Content-Type')).toBe('application/json')
    })

    it('fails with 401 without calling the server when nobody is signed in', async () => {
        const error = await errorFrom(sendAuthorized('/reports'))

        expect(error.status).toBe(401)
        expect(error.code).toBe('UNAUTHENTICATED')
        expect(fetchMock).not.toHaveBeenCalled()
    })

    it('ends the session as expired when the server answers 401', async () => {
        setAccessToken('my-token')
        fetchMock.mockResolvedValue(problem(401, { code: 'UNAUTHENTICATED' }))

        const error = await errorFrom(sendAuthorized('/reports'))

        expect(error.status).toBe(401)
        expect(getAccessToken()).toBeNull()
        expect(getSignOutNotice()).toBe('session-expired')
    })

    it('keeps a newer login when the 401 is for an older token', async () => {
        setAccessToken('old-token')
        fetchMock.mockImplementation(async () => {
            // Someone signs in again while the old request is on its way.
            setAccessToken('new-token')
            return problem(401, { code: 'UNAUTHENTICATED' })
        })

        expect((await errorFrom(sendAuthorized('/reports'))).status).toBe(401)

        expect(getAccessToken()).toBe('new-token')
        expect(getSignOutNotice()).toBeNull()
    })

    it('keeps the session on other errors', async () => {
        setAccessToken('my-token')
        fetchMock.mockResolvedValue(problem(403, {}))

        expect((await errorFrom(sendAuthorized('/users'))).status).toBe(403)

        expect(getAccessToken()).toBe('my-token')
    })

    it('passes a network failure on as it is, and keeps the session', async () => {
        setAccessToken('my-token')
        const failure = new TypeError('Failed to fetch')
        fetchMock.mockRejectedValue(failure)

        await expect(sendAuthorized('/reports')).rejects.toBe(failure)

        expect(getAccessToken()).toBe('my-token')
    })
})

describe('toApiError', () => {
    it('keeps a known problem code, the detail and the field errors', async () => {
        const fieldError = { field: 'email', code: 'Email', message: 'must be a well-formed email address' }

        const error = await toApiError(
            problem(400, { code: 'VALIDATION_FAILED', detail: 'Validation failed.', errors: [fieldError] }),
        )

        expect(error.status).toBe(400)
        expect(error.code).toBe('VALIDATION_FAILED')
        expect(error.detail).toBe('Validation failed.')
        expect(error.fieldErrors).toEqual([fieldError])
    })

    it('drops a code the app does not know and field errors of the wrong shape', async () => {
        const error = await toApiError(
            problem(409, { code: 'SOMETHING_NEW', detail: 42, errors: [{ field: 'email' }, null, 'text'] }),
        )

        expect(error.status).toBe(409)
        expect(error.code).toBeUndefined()
        expect(error.detail).toBeUndefined()
        expect(error.fieldErrors).toEqual([])
    })

    it.each([
        ['an HTML page', '<html><body>Bad gateway</body></html>'],
        ['an empty body', ''],
        ['JSON that is not an object', '"error"'],
    ])('keeps only the status for %s', async (_, body) => {
        const error = await toApiError(new Response(body, { status: 502 }))

        expect(error).toBeInstanceOf(ApiError)
        expect(error.status).toBe(502)
        expect(error.code).toBeUndefined()
        expect(error.fieldErrors).toEqual([])
    })
})

describe('readJson', () => {
    const isNamed = (data: unknown): data is { name: string } =>
        typeof (data as { name?: unknown } | null)?.name === 'string'

    it('returns a body of the right shape', async () => {
        await expect(readJson(new Response('{"name":"Piteå"}'), isNamed)).resolves.toEqual({ name: 'Piteå' })
    })

    it.each([
        ['has the wrong shape', '{"name":5}'],
        ['is not JSON', '<html></html>'],
    ])('throws an ApiError with the status when the body %s', async (_, body) => {
        const error = await errorFrom(readJson(new Response(body, { status: 200 }), isNamed))

        expect(error.status).toBe(200)
    })
})

describe('object URLs for private images', () => {
    const image = new Blob(['image'], { type: 'image/jpeg' })

    it('makes no URL when the session has ended', () => {
        setAccessToken('my-token')
        clearAccessToken()

        expect(() => createSessionObjectUrl(image, 'my-token')).toThrow(ApiError)
        expect(() => createSessionObjectUrl(image, null)).toThrow(ApiError)
        expect(URL.createObjectURL).not.toHaveBeenCalled()
    })

    it('makes no URL when someone else has signed in since', () => {
        setAccessToken('new-token')

        expect(() => createSessionObjectUrl(image, 'old-token')).toThrow(ApiError)
        expect(URL.createObjectURL).not.toHaveBeenCalled()
    })

    it('revokes every URL when the session ends, and an already revoked one only once', () => {
        setAccessToken('my-token')
        vi.mocked(URL.createObjectURL)
            .mockReturnValueOnce('blob:first')
            .mockReturnValueOnce('blob:second')
            .mockReturnValueOnce('blob:third')
        const urls = [1, 2, 3].map(() => createSessionObjectUrl(image, getSessionId()))
        expect(urls).toEqual(['blob:first', 'blob:second', 'blob:third'])

        revokeObjectUrl('blob:second')
        expect(vi.mocked(URL.revokeObjectURL).mock.calls).toEqual([['blob:second']])

        clearAccessToken()

        expect(vi.mocked(URL.revokeObjectURL).mock.calls).toEqual([['blob:second'], ['blob:first'], ['blob:third']])
    })
})

describe('login', () => {
    const answer = {
        sessionId: '550e8400-e29b-41d4-a716-446655440000',
        accessToken: 'new-token',
        tokenType: 'Bearer',
        expiresAt: new Date(Date.now() + 900_000).toISOString(),
        sessionExpiresAt: new Date(Date.now() + 432_000_000).toISOString(),
    }

    it('trims the e-mail but never the password', async () => {
        fetchMock.mockResolvedValue(new Response(JSON.stringify(answer)))

        expect(await login(' anna@kommun.se ', ' hemligt ')).toEqual(answer)
        expect(getSessionId()).toBe(answer.sessionId)
        expect(localStorage.getItem('snowy.session.v1')).toBe('active:' + answer.sessionId)

        const request = fetchMock.mock.calls[0][0]
        expect(request.url).toBe('http://localhost:8080/api/v1/auth/login')
        expect(request.method).toBe('POST')
        expect(request.credentials).toBe('include')
        expect(request.headers.get('X-Snowy-CSRF')).toBe('1')
        expect(request.headers.has('X-Snowy-Session-Id')).toBe(false)
        expect(await request.json()).toEqual({ email: 'anna@kommun.se', password: ' hemligt ' })
    })

    it('fails with the reason when the server refuses, and keeps no session', async () => {
        fetchMock.mockResolvedValue(problem(401, { code: 'INVALID_CREDENTIALS' }))

        const error = await errorFrom(login('anna@kommun.se', 'fel'))

        expect(error).toMatchObject({ status: 401, code: 'INVALID_CREDENTIALS' })
        expect(getAccessToken()).toBeNull()
    })

    it.each([
        { name: 'without a session ID', body: { ...answer, sessionId: undefined } },
        { name: 'with a malformed session ID', body: { ...answer, sessionId: '1-2-3-4-5' } },
        { name: 'without a token', body: { ...answer, accessToken: '' } },
        { name: 'with another kind of token', body: { ...answer, tokenType: 'Basic' } },
        { name: 'that is not an object', body: null },
    ])('refuses an answer $name', async ({ body }) => {
        fetchMock.mockResolvedValue(new Response(JSON.stringify(body)))
        await errorFrom(login('anna@kommun.se', 'hemligt'))
    })
})

describe('checkBackendHealth', () => {
    it.each([
        { status: 'UP', healthy: true },
        { status: 'DOWN', healthy: false },
    ])('answers $healthy for $status', async ({ status, healthy }) => {
        fetchMock.mockResolvedValue(new Response(JSON.stringify({ status })))
        expect(await checkBackendHealth()).toBe(healthy)
    })

    it('fails when the server answers with an error', async () => {
        fetchMock.mockResolvedValue(new Response('', { status: 503 }))
        await expect(checkBackendHealth()).rejects.toThrow()
    })
})
