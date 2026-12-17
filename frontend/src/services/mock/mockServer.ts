// In-memory mock of the Snowy REST API, following docs/api-contract.md and docs/openapi.yaml.
// It receives the exact Request that services/api.ts would send to the backend and answers with
// contract-shaped responses (status codes, headers, ProblemDetail errors), so the client code is the same
// in both modes. Enabled with VITE_USE_MOCK_API=true. Data lives in memory and resets on page reload.
//
// Sign in with one of the accounts in mockUsers below, all with the password "root".
// Only implements the operations the frontend uses so far: login, refresh, logout, user management, current user,
// report create/list/get/image/update/delete, surface confirmation, measurement requests
// and the AI agent (with a canned answer).

import type {
    AiStatus,
    AssignmentType,
    CurrentUserResponse,
    FieldError,
    MeasurementRequestResponse,
    MeasurementRequestStatus,
    ReportResponse,
    Role,
    SessionResponse,
    SurfaceType,
    UserPage,
    UserResponse,
} from '../../types/api'
import { isSessionId } from '../../auth/sessionCoordination'
import { isPasswordTooLong, isPasswordTooShort } from '../../utils/password'
import { codePointLength } from '../../utils/text'

const API_PREFIX = '/api/v1'
const MOCK_PASSWORD = 'root'
const TOKEN_LIFETIME_MS = 15 * 60 * 1000
const SESSION_LIFETIME_MS = 120 * 60 * 60 * 1000
const MAX_IMAGE_BYTES = 10_000_000
const MAX_PAGE_OFFSET = 2_147_483_647
const MOCK_DELAY_MS = 500
const ERROR_RATE = Number(import.meta.env.VITE_MOCK_API_ERROR_RATE ?? 0) || 0
const USER_SORTS = [
    'createdAt,asc',
    'createdAt,desc',
    'id,asc',
    'id,desc',
    'email,asc',
    'email,desc',
    'lastName,asc',
    'lastName,desc',
]
const USER_ROLES: Role[] = ['USER', 'AGENT', 'ADMIN']

const SURFACE_TYPES: SurfaceType[] = ['LOOSE_SNOW', 'PACKED_SNOW', 'SLUSH', 'ICE', 'WET_ASPHALT', 'DRY_ASPHALT', 'UNKNOWN']
const AI_STATUSES: AiStatus[] = ['PENDING', 'PROCESSING', 'COMPLETED', 'FAILED']
const REPORT_SORTS = ['createdAt,asc', 'createdAt,desc', 'id,asc', 'id,desc', 'snowDepthCm,asc', 'snowDepthCm,desc']
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp']
const REPORT_FIELDS = ['latitude', 'longitude', 'snowDepthCm', 'description']
const REQUEST_STATUSES: MeasurementRequestStatus[] = ['PENDING', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED']
const ASSIGNMENT_TYPES: AssignmentType[] = ['INDIVIDUAL', 'BROADCAST']
const REQUEST_FIELDS = ['sourceReportId', 'assignedTo', 'assignmentType', 'latitude', 'longitude', 'message']
const REQUEST_SORTS = ['createdAt,asc', 'createdAt,desc', 'id,asc', 'id,desc']

type MockUser = {
    deletedAt?: string
    id: number
    organizationId: number
    role: Role
    firstName: string
    lastName: string
    email: string
    enabled: boolean
    createdAt: string
    updatedAt: string
}

type MockOrganization = {
    name: string
    enabled: boolean
}

type StoredReport = {
    report: ReportResponse
    image: Blob
    deletedAt: string | null
}

// Dev accounts DevUser, DevAgent and DevAdmin, one per role, all in organization 1 with the password "root".
const MOCK_USER_CREATED_AT = toInstant(Date.now())
const mockUsers: MockUser[] = [
    {
        id: 7,
        organizationId: 1,
        role: 'USER',
        firstName: 'Dev',
        lastName: 'User',
        email: 'user@example.com',
        enabled: true,
        createdAt: MOCK_USER_CREATED_AT,
        updatedAt: MOCK_USER_CREATED_AT,
    },
    {
        id: 8,
        organizationId: 1,
        role: 'AGENT',
        firstName: 'Dev',
        lastName: 'Agent',
        email: 'agent@example.com',
        enabled: true,
        createdAt: MOCK_USER_CREATED_AT,
        updatedAt: MOCK_USER_CREATED_AT,
    },
    {
        id: 9,
        organizationId: 1,
        role: 'ADMIN',
        firstName: 'Dev',
        lastName: 'Admin',
        email: 'admin@example.com',
        enabled: true,
        createdAt: MOCK_USER_CREATED_AT,
        updatedAt: MOCK_USER_CREATED_AT,
    },
    // Colleagues for the admin user list, also with the password "root": names across A–Ö (Å and Ö sort
    // last in Swedish), every role, one inactive account and a second ADMIN. Maria Sjöberg (12) is the
    // author of the seeded colleague reports.
    { id: 10, organizationId: 1, role: 'USER', firstName: 'Anna', lastName: 'Berg', email: 'anna.berg@example.com', enabled: true, createdAt: MOCK_USER_CREATED_AT, updatedAt: MOCK_USER_CREATED_AT },
    { id: 11, organizationId: 1, role: 'AGENT', firstName: 'Björn', lastName: 'Lund', email: 'bjorn.lund@example.com', enabled: true, createdAt: MOCK_USER_CREATED_AT, updatedAt: MOCK_USER_CREATED_AT },
    { id: 12, organizationId: 1, role: 'USER', firstName: 'Maria', lastName: 'Sjöberg', email: 'maria.sjoberg@example.com', enabled: true, createdAt: MOCK_USER_CREATED_AT, updatedAt: MOCK_USER_CREATED_AT },
    { id: 13, organizationId: 1, role: 'USER', firstName: 'Erik', lastName: 'Holm', email: 'erik.holm@example.com', enabled: false, createdAt: MOCK_USER_CREATED_AT, updatedAt: MOCK_USER_CREATED_AT },
    { id: 14, organizationId: 1, role: 'ADMIN', firstName: 'Karin', lastName: 'Nyström', email: 'karin.nystrom@example.com', enabled: true, createdAt: MOCK_USER_CREATED_AT, updatedAt: MOCK_USER_CREATED_AT },
    { id: 15, organizationId: 1, role: 'USER', firstName: 'Åsa', lastName: 'Öberg', email: 'asa.oberg@example.com', enabled: true, createdAt: MOCK_USER_CREATED_AT, updatedAt: MOCK_USER_CREATED_AT },
    { id: 16, organizationId: 1, role: 'AGENT', firstName: 'Östen', lastName: 'Ek', email: 'osten.ek@example.com', enabled: true, createdAt: MOCK_USER_CREATED_AT, updatedAt: MOCK_USER_CREATED_AT },
    // Another municipality (author of the seeded organization 2 report): never visible to organization 1.
    { id: 31, organizationId: 2, role: 'USER', firstName: 'Per', lastName: 'Grann', email: 'per.grann@example.com', enabled: true, createdAt: MOCK_USER_CREATED_AT, updatedAt: MOCK_USER_CREATED_AT },
]

// Mock credentials stay separate from user response data and in memory only.
const mockPasswords = new Map<number, string>(mockUsers.map((user) => [user.id, MOCK_PASSWORD] as const))
// All mock requests share one simulated client IP, so only the normalized email varies.
const loginAttempts = new Map<string, { failures: number; expiresAt: number }>()
const MAX_LOGIN_FAILURES = 3
const LOGIN_WINDOW_MS = 15 * 60 * 1000
const LOGIN_BLOCK_MS = 15 * 60 * 1000
// Own profile pictures by user ID. Everyone starts without one.
const avatars = new Map<number, { image: Blob; updatedAt: string }>()
let nextUserId = Math.max(...mockUsers.map((user) => user.id)) + 1

const mockOrganizations: Record<number, MockOrganization> = {
    1: { name: 'Testkommun', enabled: true },
    2: { name: 'Grannkommun', enabled: true },
}

type MockSession = { readonly id: string; readonly user: MockUser; readonly deadline: number; version: number; revoked: boolean }
type RefreshCookie = { session: MockSession; version: number }
type CookieJar = { cookie?: RefreshCookie }

const sessions = new Set<MockSession>()
const accessTokens = new Map<string, { session: MockSession; expiresAt: number }>()
const reports = new Map<number, StoredReport>()
let nextReportId = 1
const measurementRequests: MeasurementRequestResponse[] = []

// 1x1 PNG used as the image of seeded reports.
const PLACEHOLDER_PNG = Uint8Array.from(
    atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mN8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg=='),
    (char) => char.charCodeAt(0),
)

seedReports()
seedMeasurementRequests()

// Each client models a separate browser with a private in-memory cookie jar.
// No real HttpOnly/Secure/SameSite enforcement, cross-tab sharing or persistence
// across reloads. These properties require a browser against the real backend.
export function createMockClient() {
    const jar: CookieJar = {}
    return async (request: Request, origin?: string): Promise<Response> => {
        // Snapshot at dispatch, before latency, so concurrent requests can replay a cookie.
        const cookie = request.credentials === 'include' ? jar.cookie : undefined
        await simulateLatency(request.signal)
        const url = new URL(request.url)
        const prefixIndex = url.pathname.indexOf(API_PREFIX)
        const path = prefixIndex === -1 ? url.pathname : url.pathname.slice(prefixIndex + API_PREFIX.length)
        const instance = `${API_PREFIX}${path}`
        const auth = request.method === 'POST' && ['/auth/login', '/auth/refresh', '/auth/logout'].includes(path)
        const result = await dispatch(request, url, path, instance, jar, cookie, origin)
        if (auth) result.headers.set('Cache-Control', 'no-store')
        return result
    }
}

export const handleMockRequest = createMockClient()

async function dispatch(request: Request, url: URL, path: string, instance: string,
    jar: CookieJar, cookie: RefreshCookie | undefined, origin?: string): Promise<Response> {
    try {
        if (request.method === 'POST' && path.startsWith('/auth/')) {
            if ((request.headers.get('Origin') ?? origin) !== window.location.origin ||
                request.headers.get('X-Snowy-CSRF') !== '1') {
                return problem(403, 'ACCESS_DENIED', instance, 'Access is denied.')
            }
        }
        if (ERROR_RATE > 0 && Math.random() < ERROR_RATE) {
            return problem(503, 'SERVICE_UNAVAILABLE', instance, 'Simulated temporary failure.')
        }

        if (request.method === 'POST') {
            // Like fetch, discard a new cookie when credentials are omitted.
            const destination = request.credentials === 'include' ? jar : {}
            if (path === '/auth/login') return await login(request, instance, destination)
            if (path === '/auth/refresh' || path === '/auth/logout') {
                // Fetch combines repeated header values with commas, which cannot match a UUID.
                const expected = request.headers.get('X-Snowy-Session-Id')
                if (!isSessionId(expected)) {
                    return problem(400, 'VALIDATION_FAILED', instance, 'Kontrollera de angivna uppgifterna.')
                }
                return sessionRequest(path, cookie, destination, instance, expected.toLowerCase())
            }
        }

        const session = authenticate(request)
        if (!session) {
            return problem(401, 'UNAUTHENTICATED', instance, 'Authentication is required.')
        }
        const user = session.user

        if (path === '/users/me' && request.method === 'GET') {
            return json(200, toCurrentUserResponse(user))
        }
        // PROPOSED – not in docs/api-contract.md, needs developer 4 (Marie).
        if (path === '/users/me/avatar' && request.method === 'GET') {
            const avatar = avatars.get(user.id)
            return avatar
                ? imageResponse(avatar.image)
                : problem(404, 'RESOURCE_NOT_FOUND', instance, 'The resource was not found.')
        }
        if (path === '/users/me/avatar' && request.method === 'PUT') {
            return await replaceAvatar(request, user, instance)
        }
        if (path === '/users/me/password' && request.method === 'PUT') {
            return await changeOwnPassword(request, session, instance)
        }

        if (path === '/users' && request.method === 'GET') {
            return listUsers(url.searchParams, user, instance)
        }
        if (path === '/users' && request.method === 'POST') {
            return await createUser(request, user, instance)
        }
        const userMatch = /^\/users\/([^/]+)$/.exec(path)
        if (userMatch && request.method === 'GET') {
            return getUser(userMatch[1], user, instance)
        }
        if (userMatch && request.method === 'PATCH') {
            return await updateUser(userMatch[1], request, user, instance)
        }
        if (userMatch && request.method === 'DELETE') {
            return deleteUser(userMatch[1], user, instance)
        }

        if (path === '/reports' && request.method === 'POST') {
            return await createReport(request, user, instance)
        }
        if (path === '/reports' && request.method === 'GET') {
            return listReports(url.searchParams, user, instance)
        }

        if (path === '/agent/queries' && request.method === 'POST') {
            return await queryAgent(request, user, instance)
        }

        if (path === '/measurement-requests' && request.method === 'GET') {
            return listMeasurementRequests(url.searchParams, user, instance)
        }
        if (path === '/measurement-requests' && request.method === 'POST') {
            return await createMeasurementRequest(request, user, instance)
        }
        const requestMatch = /^\/measurement-requests\/([^/]+)$/.exec(path)
        if (requestMatch && request.method === 'GET') {
            return getMeasurementRequest(requestMatch[1], user, instance)
        }
        const requestActionMatch = /^\/measurement-requests\/([^/]+)\/(accept|complete|cancel)$/.exec(path)
        if (requestActionMatch && request.method === 'POST') {
            const [, rawId, action] = requestActionMatch
            if (action === 'accept') return acceptMeasurementRequest(rawId, user, instance)
            if (action === 'cancel') return cancelMeasurementRequest(rawId, user, instance)
            return await completeMeasurementRequest(request, rawId, user, instance)
        }

        const confirmMatch = /^\/reports\/([^/]+)\/surface-confirmation$/.exec(path)
        if (confirmMatch && request.method === 'PUT') {
            return await confirmSurface(request, confirmMatch[1], user, instance)
        }

        const match = /^\/reports\/([^/]+)(\/image)?$/.exec(path)
        if (match && request.method === 'GET') {
            const id = parseId(match[1])
            if (id === null) {
                return validationProblem(instance, [fieldError('id', 'TYPE', 'Must be a positive integer.')])
            }
            const stored = reports.get(id)
            if (!stored || !isVisible(stored, user)) {
                return problem(404, 'RESOURCE_NOT_FOUND', instance, 'The resource was not found.')
            }
            return match[2] ? imageResponse(stored.image) : json(200, stored.report)
        }
        if (match && match[2] && request.method === 'PUT') {
            return await replaceReportImage(request, match[1], user, instance)
        }
        if (match && !match[2] && request.method === 'PATCH') {
            return await updateReport(request, match[1], user, instance)
        }
        if (match && !match[2] && request.method === 'DELETE') {
            return deleteReport(url.searchParams, match[1], user, instance)
        }

        return problem(404, 'RESOURCE_NOT_FOUND', instance, 'The resource was not found.')
    } catch {
        return problem(500, 'INTERNAL_ERROR', instance, 'An unexpected error occurred.')
    }
}

// POST /auth/login
function loginRateLimited(instance: string, remainingMs: number): Response {
    const response = problem(429, 'RATE_LIMITED', instance, 'För många inloggningsförsök. Försök igen senare.')
    response.headers.set('Retry-After', String(Math.ceil(remainingMs / 1000)))
    return response
}

async function login(request: Request, instance: string, jar: CookieJar): Promise<Response> {
    if (!isJsonRequest(request)) {
        return problem(415, 'UNSUPPORTED_MEDIA_TYPE', instance, 'Content type must be application/json.')
    }

    const body = await request.json().catch(() => undefined)
    if (!isPlainObject(body) || Object.keys(body).some((key) => key !== 'email' && key !== 'password')) {
        return problem(400, 'INVALID_REQUEST', instance, 'Malformed request body.')
    }

    const errors: FieldError[] = []
    if (typeof body.email !== 'string' || !body.email.trim()) {
        errors.push(fieldError('email', 'REQUIRED', 'Email is required.'))
    } else if (body.email.trim().length > 255) {
        errors.push(fieldError('email', 'LENGTH', 'Use at most 255 characters.'))
    } else if (!/^[^\s@]+@[^\s@]+$/.test(body.email.trim())) {
        // Like @Email on the real LoginRequest: a malformed email is a 400 field error, not a 401.
        errors.push(fieldError('email', 'FORMAT', 'Must be a well-formed email address.'))
    }
    if (typeof body.password !== 'string' || !body.password) {
        errors.push(fieldError('password', 'REQUIRED', 'Password is required.'))
    } else if (isPasswordTooLong(body.password)) {
        return problem(400, 'VALIDATION_FAILED', instance, 'Request validation failed.')
    }
    if (errors.length > 0) {
        return validationProblem(instance, errors)
    }

    // Email is compared case-insensitively, like the real lower(email) lookup. Unknown account or wrong
    // password give the same generic error.
    const email = (body.email as string).trim().toLowerCase()
    const now = Date.now()
    const previous = loginAttempts.get(email)
    const active = previous && previous.expiresAt > now ? previous : undefined
    if (active && active.failures >= MAX_LOGIN_FAILURES) {
        return loginRateLimited(instance, active.expiresAt - now)
    }

    const user = mockUsers.find((candidate) => !candidate.deletedAt && candidate.email.toLowerCase() === email)
    if (!user || body.password !== mockPasswords.get(user.id) || !isActiveUser(user)) {
        const failures = (active?.failures ?? 0) + 1
        if (failures === MAX_LOGIN_FAILURES) {
            loginAttempts.set(email, { failures, expiresAt: now + LOGIN_BLOCK_MS })
            return loginRateLimited(instance, LOGIN_BLOCK_MS)
        }
        loginAttempts.set(email, { failures, expiresAt: active?.expiresAt ?? now + LOGIN_WINDOW_MS })
        return problem(401, 'INVALID_CREDENTIALS', instance, 'Invalid email or password.')
    }

    const session = { id: crypto.randomUUID(), user, deadline: now + SESSION_LIFETIME_MS, version: 0, revoked: false }
    sessions.add(session)
    loginAttempts.delete(email)
    return issue(session, jar, now)
}

function issue(session: MockSession, jar: CookieJar, now: number): Response {
    for (const [token, access] of accessTokens) {
        if (access.expiresAt <= now || access.session.revoked) accessTokens.delete(token)
    }
    for (const stored of sessions) {
        if (stored.deadline <= now) sessions.delete(stored)
    }

    // Only the private cookie jar receives the new generation. Older snapshots are spent.
    jar.cookie = { session, version: ++session.version }
    const accessToken = `mock-${crypto.randomUUID()}`
    const expiresAt = Math.min(now + TOKEN_LIFETIME_MS, session.deadline)
    accessTokens.set(accessToken, { session, expiresAt })
    return json(200, {
        sessionId: session.id,
        accessToken,
        tokenType: 'Bearer',
        expiresAt: new Date(expiresAt).toISOString(),
        sessionExpiresAt: new Date(session.deadline).toISOString(),
    } satisfies SessionResponse)
}

function sessionRequest(path: '/auth/refresh' | '/auth/logout', cookie: RefreshCookie | undefined,
    jar: CookieJar, instance: string, expected: string): Response {
    const denied = () => problem(401, 'UNAUTHENTICATED', instance, 'Du behöver logga in.')
    if (!cookie || !sessions.has(cookie.session)) return denied()
    const { session, version } = cookie
    // A spent cookie identifies its own replay victim regardless of the supplied UUID.
    if (path === '/auth/refresh' && version < session.version) {
        session.revoked = true
        return denied()
    }
    if (session.id !== expected) return denied()
    if (path === '/auth/logout') {
        // A known spent cookie can confirm logout even after a lost rotation response.
        session.revoked = true
        if (jar.cookie?.session === session) delete jar.cookie
        return new Response(null, { status: 204 })
    }
    const now = Date.now()
    return live(session, now) ? issue(session, jar, now) : denied()
}

function live(session: MockSession, now: number) {
    return sessions.has(session) && !session.revoked && session.deadline > now && isActiveUser(session.user)
}

function revokeSessions(user: MockUser, keep?: MockSession) {
    for (const session of sessions) {
        if (session.user === user && session !== keep) session.revoked = true
    }
}

function authenticate(request: Request): MockSession | null {
    const header = request.headers.get('Authorization') ?? ''
    const token = header.startsWith('Bearer ') ? header.slice('Bearer '.length) : ''
    const access = accessTokens.get(token)
    const now = Date.now()
    if (!access || access.expiresAt <= now || !live(access.session, now)) {
        accessTokens.delete(token)
        return null
    }
    return access.session
}

function isActiveUser(user: MockUser): boolean {
    return !user.deletedAt && user.enabled && mockOrganizations[user.organizationId]?.enabled === true
}

function toCurrentUserResponse(user: MockUser): CurrentUserResponse {
    return {
        id: user.id,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        role: user.role,
        organization: { id: user.organizationId, name: mockOrganizations[user.organizationId].name },
        avatarUpdatedAt: avatars.get(user.id)?.updatedAt ?? null,
    }
}

// PROPOSED – not in docs/api-contract.md, needs developer 4 (Marie).
// PUT /users/me/avatar: multipart with exactly one image part, checked like a report image.
async function replaceAvatar(request: Request, user: MockUser, instance: string): Promise<Response> {
    const contentType = request.headers.get('Content-Type') ?? ''
    if (!/^multipart\/form-data;\s*boundary=/i.test(contentType)) {
        return problem(415, 'UNSUPPORTED_MEDIA_TYPE', instance, 'Content type must be multipart/form-data.')
    }

    let form: FormData
    try {
        form = await request.formData()
    } catch {
        return problem(400, 'INVALID_REQUEST', instance, 'Malformed multipart body.')
    }
    if ([...form.keys()].some((name) => name !== 'image') || form.getAll('image').length > 1) {
        return problem(400, 'INVALID_REQUEST', instance, 'Expected exactly one image part.')
    }
    const imagePart = form.get('image')
    if (imagePart === null) {
        return validationProblem(instance, [fieldError('image', 'REQUIRED', 'Image part is required.')])
    }
    if (!(imagePart instanceof Blob)) {
        return problem(400, 'INVALID_REQUEST', instance, 'The image part must be a file.')
    }
    const rejected = await rejectImage(imagePart, instance)
    if (rejected) return rejected

    const image = new Blob([await imagePart.arrayBuffer()], { type: imagePart.type })
    if (!isActiveUser(user)) return problem(401, 'UNAUTHENTICATED', instance, 'Authentication is required.')
    avatars.set(user.id, { image, updatedAt: toInstant(Date.now()) })
    return json(200, toCurrentUserResponse(user))
}

// PUT /users/me/password. Only the calling session survives.
async function changeOwnPassword(userRequest: Request, session: MockSession, instance: string): Promise<Response> {
    const user = session.user
    if (!isJsonRequest(userRequest)) {
        return problem(415, 'UNSUPPORTED_MEDIA_TYPE', instance, 'Content type must be application/json.')
    }

    const body = await userRequest.json().catch(() => undefined)
    if (!isPlainObject(body) || Object.keys(body).some((key) => key !== 'currentPassword' && key !== 'newPassword')) {
        return problem(400, 'INVALID_REQUEST', instance, 'Malformed request body.')
    }

    const errors: FieldError[] = []
    for (const field of ['currentPassword', 'newPassword'] as const) {
        const value = body[field]
        if (value === null || value === undefined || value === '') {
            errors.push(fieldError(field, 'REQUIRED', 'Value is required.'))
        } else if (typeof value !== 'string') {
            errors.push(fieldError(field, 'TYPE', 'Must be text.'))
        }
    }
    if (errors.length > 0) {
        return validationProblem(instance, errors)
    }

    const currentPassword = body.currentPassword as string
    if (authenticate(userRequest) !== session) return problem(401, 'UNAUTHENTICATED', instance, 'Authentication is required.')
    const newPassword = body.newPassword as string
    if (isPasswordTooLong(currentPassword) || mockPasswords.get(user.id) !== currentPassword) {
        return problem(400, 'CURRENT_PASSWORD_INVALID', instance, 'The current password is incorrect.')
    }
    if (isPasswordTooShort(newPassword) || isPasswordTooLong(newPassword)) {
        return problem(400, 'VALIDATION_FAILED', instance, 'Request validation failed.')
    }

    const updatedAt = toInstant(Date.now())
    mockPasswords.set(user.id, newPassword)
    revokeSessions(user, session)
    user.updatedAt = updatedAt
    return new Response(null, { status: 204 })
}

// GET /users. ADMIN sees only users in their own organization.
function listUsers(params: URLSearchParams, user: MockUser, instance: string): Response {
    if (user.role !== 'ADMIN') {
        return problem(403, 'ACCESS_DENIED', instance, 'Access is denied.')
    }

    const duplicate = [...new Set(params.keys())].find((key) => params.getAll(key).length > 1)
    if (duplicate) {
        return problem(400, 'INVALID_REQUEST', instance, `Duplicate query parameter: ${duplicate}.`)
    }
    if ([...params.keys()].some((key) => !['page', 'size', 'sort', 'enabled'].includes(key))) {
        return problem(400, 'INVALID_REQUEST', instance, 'Unexpected query parameter.')
    }

    const errors: FieldError[] = []
    const page = parseIntegerParam(params, 'page', 0, 0, 2_147_483_647, errors)
    const size = parseIntegerParam(params, 'size', 20, 1, 100, errors)
    const sort = params.get('sort') ?? 'createdAt,desc'
    if (!USER_SORTS.includes(sort)) {
        errors.push(fieldError('sort', 'ENUM', 'Unsupported sort.'))
    }
    if (page * size > MAX_PAGE_OFFSET) {
        errors.push(fieldError('page', 'RANGE', 'Page offset is too large.'))
    }

    const enabledText = params.get('enabled')
    let enabled: boolean | undefined
    if (enabledText !== null) {
        if (enabledText === 'true') enabled = true
        else if (enabledText === 'false') enabled = false
        else errors.push(fieldError('enabled', 'TYPE', 'Must be true or false.'))
    }
    if (errors.length > 0) {
        return validationProblem(instance, errors)
    }

    const [field, direction] = sort.split(',') as ['createdAt' | 'id' | 'email' | 'lastName', 'asc' | 'desc']
    const sign = direction === 'asc' ? 1 : -1
    const matching = mockUsers
        .filter((candidate) => !candidate.deletedAt && candidate.organizationId === user.organizationId)
        .filter((candidate) => enabled === undefined || candidate.enabled === enabled)
        .sort((a, b) => {
            const primary = field === 'id'
                ? a.id - b.id
                : field === 'createdAt'
                    ? Date.parse(a.createdAt) - Date.parse(b.createdAt)
                    : a[field].localeCompare(b[field])
            return sign * (primary || (field === 'id' ? 0 : a.id - b.id))
        })

    const totalElements = matching.length
    const response: UserPage = {
        items: matching.slice(page * size, page * size + size).map(toUserResponse),
        page,
        size,
        totalElements,
        totalPages: Math.ceil(totalElements / size),
    }
    return json(200, response)
}

function toUserResponse(user: MockUser): UserResponse {
    return {
        id: user.id,
        organizationId: user.organizationId,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        role: user.role,
        enabled: user.enabled,
        createdAt: user.createdAt,
        updatedAt: user.updatedAt,
    }
}

// POST /users. The active administrator's organization is always supplied by the mock server.
async function createUser(request: Request, administrator: MockUser, instance: string): Promise<Response> {
    if (administrator.role !== 'ADMIN') {
        return problem(403, 'ACCESS_DENIED', instance, 'Access is denied.')
    }
    if (!isJsonRequest(request)) {
        return problem(415, 'UNSUPPORTED_MEDIA_TYPE', instance, 'Content type must be application/json.')
    }

    const body = await request.json().catch(() => undefined)
    const allowedFields = ['email', 'password', 'firstName', 'lastName', 'role', 'enabled']
    if (!isPlainObject(body) || Object.keys(body).some((key) => !allowedFields.includes(key))) {
        return problem(400, 'INVALID_REQUEST', instance, 'Malformed request body.')
    }

    if ((body.role !== undefined && body.role !== null
            && (typeof body.role !== 'string' || !USER_ROLES.includes(body.role as Role))) ||
        (body.enabled !== undefined && body.enabled !== null && typeof body.enabled !== 'boolean')) {
        return problem(400, 'INVALID_REQUEST', instance, 'Malformed request body.')
    }

    const errors: FieldError[] = []
    let email = ''
    if (body.email === null || body.email === undefined) {
        errors.push(fieldError('email', 'BLANK', 'Must not be blank.'))
    } else if (typeof body.email !== 'string') {
        errors.push(fieldError('email', 'TYPE', 'Must be text.'))
    } else {
        email = body.email.trim()
        if (!/\S/.test(email)) {
            errors.push(fieldError('email', 'BLANK', 'Must not be blank.'))
        } else {
            if (email.length > 255) errors.push(fieldError('email', 'LENGTH', 'Use at most 255 characters.'))
            if (!/^[^\s@]+@[^\s@]+$/.test(email)) {
                errors.push(fieldError('email', 'FORMAT', 'Must be a well-formed email address.'))
            }
        }
    }

    if (typeof body.password !== 'string' || body.password.length === 0) {
        errors.push(fieldError('password', 'REQUIRED', 'Value is required.'))
    }
    for (const field of ['firstName', 'lastName'] as const) {
        const value = body[field]
        if (value === null || value === undefined || (typeof value === 'string' && !/\S/.test(value))) {
            errors.push(fieldError(field, 'BLANK', 'Must not be blank.'))
        } else if (typeof value !== 'string') {
            errors.push(fieldError(field, 'TYPE', 'Must be text.'))
        } else if (value.length > 100) {
            errors.push(fieldError(field, 'LENGTH', 'Use at most 100 characters.'))
        }
    }
    if (body.role === null || body.role === undefined) {
        errors.push(fieldError('role', 'REQUIRED', 'Value is required.'))
    }
    if (errors.length > 0) {
        return validationProblem(instance, errors)
    }

    const password = body.password as string
    if (isPasswordTooShort(password) || isPasswordTooLong(password)) {
        return problem(400, 'VALIDATION_FAILED', instance, 'Request validation failed.')
    }

    const normalizedEmail = email.toLowerCase()
    if (mockUsers.some((candidate) => candidate.email.toLowerCase() === normalizedEmail)) {
        return problem(409, 'EMAIL_UNAVAILABLE', instance, 'The email address cannot be used.')
    }

    const id = nextUserId++
    const now = toInstant(Date.now())
    const newUser: MockUser = {
        id,
        organizationId: administrator.organizationId,
        email,
        firstName: body.firstName as string,
        lastName: body.lastName as string,
        role: body.role as Role,
        enabled: body.enabled !== false,
        createdAt: now,
        updatedAt: now,
    }
    mockPasswords.set(id, password)
    mockUsers.push(newUser)

    return json(201, toUserResponse(newUser), { Location: `${API_PREFIX}/users/${id}` })
}

// PATCH /users/{id}. Validate and check all conflicts before mutating the in-memory user.
async function updateUser(idText: string, request: Request, administrator: MockUser, instance: string): Promise<Response> {
    const id = parseId(idText)
    if (id === null) {
        return validationProblem(instance, [fieldError('id', 'TYPE', 'Must be a positive integer.')])
    }
    if (!isJsonRequest(request)) {
        return problem(415, 'UNSUPPORTED_MEDIA_TYPE', instance, 'Content type must be application/json.')
    }

    const body = await request.json().catch(() => undefined)
    const allowedFields = ['email', 'firstName', 'lastName', 'role', 'enabled']
    if (!isPlainObject(body) || Object.keys(body).some((key) => !allowedFields.includes(key))) {
        return problem(400, 'INVALID_REQUEST', instance, 'Malformed request body.')
    }

    if ((body.role !== undefined && body.role !== null
            && (typeof body.role !== 'string' || !USER_ROLES.includes(body.role as Role))) ||
        (body.enabled !== undefined && body.enabled !== null && typeof body.enabled !== 'boolean')) {
        return problem(400, 'INVALID_REQUEST', instance, 'Malformed request body.')
    }

    const errors: FieldError[] = []
    let email: string | undefined
    if (body.email !== null && body.email !== undefined) {
        if (typeof body.email !== 'string') {
            errors.push(fieldError('email', 'TYPE', 'Must be text.'))
        } else {
            email = body.email.trim()
            if (email.length > 255) errors.push(fieldError('email', 'LENGTH', 'Use at most 255 characters.'))
            if (email && !/^[^\s@]+@[^\s@]+$/.test(email)) {
                errors.push(fieldError('email', 'FORMAT', 'Must be a well-formed email address.'))
            }
        }
    }
    for (const field of ['firstName', 'lastName'] as const) {
        const value = body[field]
        if (value !== null && value !== undefined) {
            if (typeof value !== 'string') {
                errors.push(fieldError(field, 'TYPE', 'Must be text.'))
            } else if (value.length > 100) {
                errors.push(fieldError(field, 'LENGTH', 'Use at most 100 characters.'))
            }
        }
    }
    if (errors.length > 0) {
        return validationProblem(instance, errors)
    }

    if (administrator.role !== 'ADMIN') {
        return problem(403, 'ACCESS_DENIED', instance, 'Access is denied.')
    }
    if (body.email == null && body.firstName == null && body.lastName == null
            && body.role == null && body.enabled == null) {
        return problem(400, 'VALIDATION_FAILED', instance, 'Updated user fields must not be blank.')
    }

    const target = findManagedUser(id, administrator)
    if (!target) {
        return problem(404, 'RESOURCE_NOT_FOUND', instance, 'The resource was not found.')
    }

    const role = body.role == null ? target.role : body.role as Role
    const enabled = body.enabled == null ? target.enabled : body.enabled as boolean
    if ((role !== 'ADMIN' || !enabled) && isLastActiveAdmin(target)) {
        return problem(409, 'ACTIVE_ADMIN_REQUIRED', instance, 'At least one active ADMIN must remain in the system.')
    }

    const firstName = body.firstName == null ? target.firstName : (body.firstName as string).trim()
    const lastName = body.lastName == null ? target.lastName : (body.lastName as string).trim()
    const nextEmail = body.email == null ? target.email : email as string
    if ((body.email != null && !nextEmail) || (body.firstName != null && !firstName)
            || (body.lastName != null && !lastName)) {
        return problem(400, 'VALIDATION_FAILED', instance, 'Updated user fields must not be blank.')
    }
    if (body.email != null && mockUsers.some((candidate) =>
        candidate.id !== id && candidate.email.toLowerCase() === nextEmail.toLowerCase()
    )) {
        return problem(409, 'EMAIL_UNAVAILABLE', instance, 'The email address cannot be used.')
    }

    const updatedAt = toInstant(Date.now())
    target.email = nextEmail
    target.firstName = firstName
    target.lastName = lastName
    target.role = role
    if (!enabled) revokeSessions(target)
    target.enabled = enabled
    target.updatedAt = updatedAt

    return json(200, toUserResponse(target))
}

// True when the target is the only enabled ADMIN left in an enabled organization. The check is global
// across organizations, like the backend's ActiveAdminGuard.
function isLastActiveAdmin(target: MockUser): boolean {
    return target.role === 'ADMIN' && isActiveUser(target)
        && mockUsers.filter((candidate) => candidate.role === 'ADMIN' && isActiveUser(candidate)).length <= 1
}

function findManagedUser(id: number, administrator: MockUser): MockUser | undefined {
    return mockUsers.find((candidate) =>
        candidate.id === id && candidate.organizationId === administrator.organizationId && !candidate.deletedAt)
}

// GET /users/{id}. ADMIN only; a user in another organization is indistinguishable from a missing one.
function getUser(idText: string, administrator: MockUser, instance: string): Response {
    const id = parseId(idText)
    if (id === null) {
        return validationProblem(instance, [fieldError('id', 'TYPE', 'Must be a positive integer.')])
    }
    if (administrator.role !== 'ADMIN') {
        return problem(403, 'ACCESS_DENIED', instance, 'Access is denied.')
    }
    const target = findManagedUser(id, administrator)
    if (!target) {
        return problem(404, 'RESOURCE_NOT_FOUND', instance, 'The resource was not found.')
    }
    return json(200, toUserResponse(target))
}

// Keep the identity referenced by historical reports and measurement requests.
function deleteUser(idText: string, administrator: MockUser, instance: string): Response {
    if (administrator.role !== 'ADMIN') {
        return problem(403, 'ACCESS_DENIED', instance, 'Access is denied.')
    }
    const id = parseId(idText)
    if (id === null) {
        return validationProblem(instance, [fieldError('id', 'TYPE', 'Must be a positive integer.')])
    }
    if (id === administrator.id) {
        return problem(403, 'ACCESS_DENIED', instance, 'Access is denied.')
    }
    const target = findManagedUser(id, administrator)
    if (!target) {
        return problem(404, 'RESOURCE_NOT_FOUND', instance, 'The resource was not found.')
    }
    if (isLastActiveAdmin(target)) {
        return problem(409, 'ACTIVE_ADMIN_REQUIRED', instance, 'At least one active ADMIN must remain in the system.')
    }

    // Technical addresses share the same case-insensitive namespace as ordinary accounts.
    const emails = new Set(mockUsers.map((candidate) => candidate.email.toLowerCase()))
    let replacement = `deleted-${id}@deleted.invalid`
    let suffix = 0
    while (emails.has(replacement)) {
        replacement = `deleted-${id}-${++suffix}@deleted.invalid`
    }
    target.firstName = 'Borttagen'
    target.lastName = 'användare'
    target.email = replacement
    target.enabled = false
    target.deletedAt = toInstant(Date.now())
    target.updatedAt = target.deletedAt
    mockPasswords.delete(id)
    avatars.delete(id)
    revokeSessions(target)
    return new Response(null, { status: 204 })
}

// POST /reports
async function createReport(request: Request, user: MockUser, instance: string): Promise<Response> {
    const upload = await readReportUpload(request, instance)
    if (upload instanceof Response) return upload

    const report = storeReport(upload, user)
    return json(201, report, { Location: `${API_PREFIX}/reports/${report.id}` })
}

type ReportUpload = {
    body: Pick<ReportResponse, 'latitude' | 'longitude' | 'snowDepthCm'> & { description?: string | null }
    image: Blob
}

// The multipart ReportUpload of POST /reports and of completing a measurement request. Returns the error
// response when something is wrong; nothing is saved until storeReport.
async function readReportUpload(request: Request, instance: string): Promise<ReportUpload | Response> {
    const contentType = request.headers.get('Content-Type') ?? ''
    if (!/^multipart\/form-data;\s*boundary=/i.test(contentType)) {
        return problem(415, 'UNSUPPORTED_MEDIA_TYPE', instance, 'Content type must be multipart/form-data.')
    }

    let form: FormData
    try {
        form = await request.formData()
    } catch {
        return problem(400, 'INVALID_REQUEST', instance, 'Malformed multipart body.')
    }

    const partNames = [...form.keys()]
    const hasUnknownPart = partNames.some((name) => name !== 'report' && name !== 'image')
    if (hasUnknownPart || form.getAll('report').length > 1 || form.getAll('image').length > 1) {
        return problem(400, 'INVALID_REQUEST', instance, 'Expected exactly one report part and one image part.')
    }

    const reportPart = form.get('report')
    const imagePart = form.get('image')
    const errors: FieldError[] = []

    if (reportPart === null) {
        errors.push(fieldError('report', 'REQUIRED', 'Report part is required.'))
    }
    if (imagePart === null) {
        errors.push(fieldError('image', 'REQUIRED', 'Image part is required.'))
    }
    if (errors.length > 0) {
        return validationProblem(instance, errors)
    }

    // The report must be a JSON part, never a plain text field. The image must be a file.
    if (!(reportPart instanceof Blob) || !reportPart.type.startsWith('application/json')) {
        return problem(415, 'UNSUPPORTED_MEDIA_TYPE', instance, 'The report part must be application/json.')
    }
    if (!(imagePart instanceof Blob)) {
        return problem(400, 'INVALID_REQUEST', instance, 'The image part must be a file.')
    }

    let body: unknown
    try {
        body = JSON.parse(await reportPart.text())
    } catch {
        return problem(400, 'INVALID_REQUEST', instance, 'Malformed JSON in the report part.')
    }
    if (!isPlainObject(body) || Object.keys(body).some((key) => !REPORT_FIELDS.includes(key))) {
        return problem(400, 'INVALID_REQUEST', instance, 'Unexpected or malformed report fields.')
    }

    validateNumber(body.latitude, 'report.latitude', -90, 90, errors)
    validateNumber(body.longitude, 'report.longitude', -180, 180, errors)
    validateSnowDepth(body.snowDepthCm, 'report.snowDepthCm', errors)
    if (body.description !== undefined && body.description !== null) {
        if (typeof body.description !== 'string') {
            errors.push(fieldError('report.description', 'TYPE', 'Must be text or null.'))
        } else if (codePointLength(body.description) > 1000) {
            errors.push(fieldError('report.description', 'LENGTH', 'Use at most 1000 characters.'))
        }
    }
    if (errors.length > 0) {
        return validationProblem(instance, errors)
    }

    const rejected = await rejectImage(imagePart, instance)
    if (rejected) return rejected

    return {
        body: body as ReportUpload['body'],
        image: new Blob([await imagePart.arrayBuffer()], { type: imagePart.type }),
    }
}

function storeReport({ body, image }: ReportUpload, user: MockUser): ReportResponse {
    const now = toInstant(Date.now())
    const report: ReportResponse = {
        id: nextReportId++,
        organizationId: user.organizationId,
        userId: user.id,
        latitude: body.latitude,
        longitude: body.longitude,
        snowDepthCm: body.snowDepthCm,
        description: body.description ?? null,
        surfaceType: null,
        confirmedAt: null,
        aiStatus: 'PENDING',
        aiSurfaceType: null,
        aiAnalysis: null,
        aiModel: null,
        aiAnalyzedAt: null,
        createdAt: now,
        updatedAt: now,
        editedAt: null,
        version: 0,
    }
    reports.set(report.id, { report, image, deletedAt: null })
    return report
}

// PUT /reports/{id}/surface-confirmation. Original author only, any AI status, explicit version.
async function confirmSurface(request: Request, rawId: string, user: MockUser, instance: string): Promise<Response> {
    const id = parseId(rawId)
    if (id === null) {
        return validationProblem(instance, [fieldError('id', 'TYPE', 'Must be a positive integer.')])
    }
    const stored = reports.get(id)
    if (!stored || !isVisible(stored, user)) {
        return problem(404, 'RESOURCE_NOT_FOUND', instance, 'The resource was not found.')
    }
    if (stored.report.userId !== user.id) {
        return problem(403, 'ACCESS_DENIED', instance, 'Only the author may confirm the surface.')
    }
    if (!isJsonRequest(request)) {
        return problem(415, 'UNSUPPORTED_MEDIA_TYPE', instance, 'Content type must be application/json.')
    }

    const body = await request.json().catch(() => undefined)
    if (!isPlainObject(body) || Object.keys(body).some((key) => key !== 'version' && key !== 'surfaceType')) {
        return problem(400, 'INVALID_REQUEST', instance, 'Malformed request body.')
    }
    const errors: FieldError[] = []
    if (!Number.isSafeInteger(body.version) || (body.version as number) < 0) {
        errors.push(fieldError('version', 'TYPE', 'Must be a nonnegative integer.'))
    }
    if (!SURFACE_TYPES.includes(body.surfaceType as SurfaceType)) {
        errors.push(fieldError('surfaceType', 'ENUM', 'Unsupported surface type.'))
    }
    if (errors.length > 0) {
        return validationProblem(instance, errors)
    }
    if (body.version !== stored.report.version) {
        return problem(409, 'REPORT_VERSION_CONFLICT', instance, 'The report has been changed.')
    }

    const now = toInstant(Date.now())
    // The first confirmation completes the report; only a later, different choice is an edit.
    const edited = stored.report.surfaceType !== null && stored.report.surfaceType !== body.surfaceType
    stored.report = {
        ...stored.report,
        surfaceType: body.surfaceType as SurfaceType,
        confirmedAt: now,
        updatedAt: now,
        editedAt: edited ? now : stored.report.editedAt,
        version: stored.report.version + 1,
    }
    return json(200, stored.report)
}

// PATCH /reports/{id}. The author or an ADMIN, with an explicit version. Omitted fields stay unchanged and
// only description may be null (clears it).
async function updateReport(request: Request, rawId: string, user: MockUser, instance: string): Promise<Response> {
    const id = parseId(rawId)
    if (id === null) {
        return validationProblem(instance, [fieldError('id', 'TYPE', 'Must be a positive integer.')])
    }
    const stored = reports.get(id)
    if (!stored || !isVisible(stored, user)) {
        return problem(404, 'RESOURCE_NOT_FOUND', instance, 'The resource was not found.')
    }
    if (stored.report.userId !== user.id && user.role !== 'ADMIN') {
        return problem(403, 'ACCESS_DENIED', instance, 'Only the author or an ADMIN may correct the report.')
    }
    if (!isJsonRequest(request)) {
        return problem(415, 'UNSUPPORTED_MEDIA_TYPE', instance, 'Content type must be application/json.')
    }

    const body = await request.json().catch(() => undefined)
    if (!isPlainObject(body) || Object.keys(body).some((key) => key !== 'version' && !REPORT_FIELDS.includes(key))) {
        return problem(400, 'INVALID_REQUEST', instance, 'Malformed request body.')
    }
    const errors: FieldError[] = []
    if (!Number.isSafeInteger(body.version) || (body.version as number) < 0) {
        errors.push(fieldError('version', 'TYPE', 'Must be a nonnegative integer.'))
    }
    if (Object.keys(body).length < 2) {
        errors.push(fieldError('request', 'REQUIRED', 'At least one field to change is required.'))
    }
    if (body.latitude !== undefined) validateNumber(body.latitude, 'latitude', -90, 90, errors)
    if (body.longitude !== undefined) validateNumber(body.longitude, 'longitude', -180, 180, errors)
    if (body.snowDepthCm !== undefined) validateSnowDepth(body.snowDepthCm, 'snowDepthCm', errors)
    if (body.description !== undefined && body.description !== null) {
        if (typeof body.description !== 'string') {
            errors.push(fieldError('description', 'TYPE', 'Must be text or null.'))
        } else if (codePointLength(body.description) > 1000) {
            errors.push(fieldError('description', 'LENGTH', 'Use at most 1000 characters.'))
        }
    }
    if (errors.length > 0) {
        return validationProblem(instance, errors)
    }
    if (body.version !== stored.report.version) {
        return problem(409, 'REPORT_VERSION_CONFLICT', instance, 'The report has been changed.')
    }

    const { version, ...changes } = body as { version: number } & Partial<ReportResponse>
    const now = toInstant(Date.now())
    const edited = Object.entries(changes).some(([key, value]) => stored.report[key as keyof ReportResponse] !== value)
    stored.report = {
        ...stored.report,
        ...changes,
        updatedAt: now,
        editedAt: edited ? now : stored.report.editedAt,
        version: version + 1,
    }
    return json(200, stored.report)
}

// PUT /reports/{id}/image. The author or an ADMIN, with the version as a text part. Clears the confirmed surface
// and the AI result, and records the manual edit time.
async function replaceReportImage(
    request: Request,
    rawId: string,
    user: MockUser,
    instance: string,
): Promise<Response> {
    const id = parseId(rawId)
    if (id === null) {
        return validationProblem(instance, [fieldError('id', 'TYPE', 'Must be a positive integer.')])
    }
    if (!/^multipart\/form-data;\s*boundary=/i.test(request.headers.get('Content-Type') ?? '')) {
        return problem(415, 'UNSUPPORTED_MEDIA_TYPE', instance, 'Content type must be multipart/form-data.')
    }
    const form = await request.formData().catch(() => null)
    const versionText = form?.get('version')
    const image = form?.get('image')
    const version = typeof versionText === 'string' && /^\d+$/.test(versionText) ? Number(versionText) : NaN
    if (!form || [...form.keys()].length !== 2 || !(image instanceof Blob) || !Number.isSafeInteger(version)) {
        return problem(400, 'INVALID_REQUEST', instance, 'Expected exactly one version part and one image part.')
    }

    const findReplaceable = () => {
        const stored = reports.get(id)
        if (!stored || !isVisible(stored, user)) {
            return problem(404, 'RESOURCE_NOT_FOUND', instance, 'The resource was not found.')
        }
        if (stored.report.userId !== user.id && user.role !== 'ADMIN') {
            return problem(403, 'ACCESS_DENIED', instance, 'Only the author or an ADMIN may replace the image.')
        }
        if (version !== stored.report.version) {
            return problem(409, 'REPORT_VERSION_CONFLICT', instance, 'The report has been changed.')
        }
        return stored
    }
    const found = findReplaceable()
    if (found instanceof Response) return found
    const rejected = await rejectImage(image, instance)
    if (rejected) return rejected
    const copy = new Blob([await image.arrayBuffer()], { type: image.type })

    // Again, since another request may have changed the report meanwhile. Nothing below waits.
    const stored = findReplaceable()
    if (stored instanceof Response) return stored
    stored.image = copy
    const now = toInstant(Date.now())
    stored.report = {
        ...stored.report,
        surfaceType: null,
        confirmedAt: null,
        aiStatus: 'PENDING',
        aiSurfaceType: null,
        aiAnalysis: null,
        aiModel: null,
        aiAnalyzedAt: null,
        updatedAt: now,
        editedAt: now,
        version: version + 1,
    }
    return json(200, stored.report)
}

// DELETE /reports/{id}?version=. ADMIN only. Soft delete: later reads answer 404.
function deleteReport(params: URLSearchParams, rawId: string, user: MockUser, instance: string): Response {
    const id = parseId(rawId)
    if (id === null) {
        return validationProblem(instance, [fieldError('id', 'TYPE', 'Must be a positive integer.')])
    }
    const versionText = params.get('version') ?? ''
    const version = /^\d+$/.test(versionText) ? Number(versionText) : NaN
    if (!Number.isSafeInteger(version)) {
        return validationProblem(instance, [fieldError('version', 'REQUIRED', 'Must be a nonnegative integer.')])
    }
    if (user.role !== 'ADMIN') {
        return problem(403, 'ACCESS_DENIED', instance, 'Access is denied.')
    }
    const stored = reports.get(id)
    if (!stored || !isVisible(stored, user)) {
        return problem(404, 'RESOURCE_NOT_FOUND', instance, 'The resource was not found.')
    }
    if (version !== stored.report.version) {
        return problem(409, 'REPORT_VERSION_CONFLICT', instance, 'The report has been changed.')
    }

    stored.deletedAt = toInstant(Date.now())
    return new Response(null, { status: 204 })
}

// GET /reports
function listReports(params: URLSearchParams, user: MockUser, instance: string): Response {
    const duplicate = [...new Set(params.keys())].find((key) => params.getAll(key).length > 1)
    if (duplicate) {
        return problem(400, 'INVALID_REQUEST', instance, `Duplicate query parameter: ${duplicate}.`)
    }

    const errors: FieldError[] = []
    const page = parseIntegerParam(params, 'page', 0, 0, 2_147_483_647, errors)
    const size = parseIntegerParam(params, 'size', 20, 1, 100, errors)
    const sort = params.get('sort') ?? 'createdAt,desc'
    if (!REPORT_SORTS.includes(sort)) {
        errors.push(fieldError('sort', 'ENUM', 'Unsupported sort.'))
    }
    if (errors.length === 0 && page * size > MAX_PAGE_OFFSET) {
        errors.push(fieldError('page', 'RANGE', 'Page offset is too large.'))
    }

    const bbox = parseBbox(params.get('bbox'), errors)
    const surfaceType = parseEnumParam(params, 'surfaceType', SURFACE_TYPES, errors)
    const aiStatus = parseEnumParam(params, 'aiStatus', AI_STATUSES, errors)
    const minDepth = parseDepthParam(params, 'minSnowDepthCm', errors)
    const maxDepth = parseDepthParam(params, 'maxSnowDepthCm', errors)
    if (minDepth !== undefined && maxDepth !== undefined && minDepth > maxDepth) {
        errors.push(fieldError('minSnowDepthCm', 'RANGE', 'Minimum must not exceed maximum.'))
    }
    const createdFrom = parseInstantParam(params, 'createdFrom', errors)
    const createdTo = parseInstantParam(params, 'createdTo', errors)
    if (createdFrom !== undefined && createdTo !== undefined && createdFrom > createdTo) {
        errors.push(fieldError('createdFrom', 'RANGE', 'Start must not be after end.'))
    }
    const userIdText = params.get('userId')
    const userId = userIdText === null ? undefined : parseId(userIdText)
    if (userId === null) {
        errors.push(fieldError('userId', 'TYPE', 'Must be a positive integer.'))
    }
    if (errors.length > 0) {
        return validationProblem(instance, errors)
    }

    // USER may only filter on their own ID; another ID is denied without any lookup.
    if (user.role === 'USER' && userId !== undefined && userId !== user.id) {
        return problem(403, 'ACCESS_DENIED', instance, 'Access is denied.')
    }

    const matching = [...reports.values()]
        .filter((stored) => isVisible(stored, user))
        .map((stored) => stored.report)
        .filter((report) => {
            if (bbox) {
                const [west, south, east, north] = bbox
                if (report.longitude < west || report.longitude > east) return false
                if (report.latitude < south || report.latitude > north) return false
            }
            if (surfaceType !== undefined && report.surfaceType !== surfaceType) return false
            if (aiStatus !== undefined && report.aiStatus !== aiStatus) return false
            if (minDepth !== undefined && report.snowDepthCm < minDepth) return false
            if (maxDepth !== undefined && report.snowDepthCm > maxDepth) return false
            const createdAt = Date.parse(report.createdAt)
            if (createdFrom !== undefined && createdAt < createdFrom) return false
            if (createdTo !== undefined && createdAt > createdTo) return false
            if (userId !== undefined && report.userId !== userId) return false
            return true
        })

    // One field,direction pair with id in the same direction as tie-breaker.
    const [field, direction] = sort.split(',') as ['createdAt' | 'id' | 'snowDepthCm', 'asc' | 'desc']
    const sign = direction === 'asc' ? 1 : -1
    const sortValue = (report: ReportResponse) => (field === 'createdAt' ? Date.parse(report.createdAt) : report[field])
    matching.sort((a, b) => sign * (sortValue(a) - sortValue(b) || a.id - b.id))

    const totalElements = matching.length
    return json(200, {
        items: matching.slice(page * size, page * size + size),
        page,
        size,
        totalElements,
        totalPages: Math.ceil(totalElements / size),
    })
}

// GET /measurement-requests
function listMeasurementRequests(params: URLSearchParams, user: MockUser, instance: string): Response {
    const duplicate = [...new Set(params.keys())].find((key) => params.getAll(key).length > 1)
    if (duplicate) {
        return problem(400, 'INVALID_REQUEST', instance, `Duplicate query parameter: ${duplicate}.`)
    }

    const errors: FieldError[] = []
    const page = parseIntegerParam(params, 'page', 0, 0, 2_147_483_647, errors)
    const size = parseIntegerParam(params, 'size', 20, 1, 100, errors)
    const sort = params.get('sort') ?? 'createdAt,desc'
    if (!REQUEST_SORTS.includes(sort)) {
        errors.push(fieldError('sort', 'ENUM', 'Unsupported sort.'))
    }
    if (errors.length === 0 && page * size > MAX_PAGE_OFFSET) {
        errors.push(fieldError('page', 'RANGE', 'Page offset is too large.'))
    }
    const status = parseEnumParam(params, 'status', REQUEST_STATUSES, errors)
    const assignmentType = parseEnumParam(params, 'assignmentType', ASSIGNMENT_TYPES, errors)
    if (errors.length > 0) {
        return validationProblem(instance, errors)
    }

    const matching = measurementRequests.filter(
        (item) =>
            isRequestVisible(item, user) &&
            (status === undefined || item.status === status) &&
            (assignmentType === undefined || item.assignmentType === assignmentType),
    )

    const [field, direction] = sort.split(',') as ['createdAt' | 'id', 'asc' | 'desc']
    const sign = direction === 'asc' ? 1 : -1
    const sortValue = (item: MeasurementRequestResponse) => (field === 'createdAt' ? Date.parse(item.createdAt) : item.id)
    matching.sort((a, b) => sign * (sortValue(a) - sortValue(b) || a.id - b.id))

    const totalElements = matching.length
    return json(200, {
        items: matching.slice(page * size, page * size + size),
        page,
        size,
        totalElements,
        totalPages: Math.ceil(totalElements / size),
    })
}

// POST /measurement-requests. AGENT and ADMIN only. Starts as PENDING; the server sets who created it.
async function createMeasurementRequest(request: Request, user: MockUser, instance: string): Promise<Response> {
    if (user.role === 'USER') {
        return problem(403, 'ACCESS_DENIED', instance, 'Access is denied.')
    }
    if (!isJsonRequest(request)) {
        return problem(415, 'UNSUPPORTED_MEDIA_TYPE', instance, 'Content type must be application/json.')
    }

    const body = await request.json().catch(() => undefined)
    if (!isPlainObject(body) || Object.keys(body).some((key) => !REQUEST_FIELDS.includes(key))) {
        return problem(400, 'INVALID_REQUEST', instance, 'Malformed request body.')
    }
    const { assignmentType, message } = body
    const assignedTo = body.assignedTo ?? null
    const sourceReportId = body.sourceReportId ?? null
    const isId = (value: unknown) => Number.isSafeInteger(value) && (value as number) >= 1

    const errors: FieldError[] = []
    validateNumber(body.latitude, 'latitude', -90, 90, errors)
    validateNumber(body.longitude, 'longitude', -180, 180, errors)
    if (typeof message !== 'string' || !/\S/.test(message)) {
        errors.push(fieldError('message', 'BLANK', 'Message must not be blank.'))
    } else if (codePointLength(message) > 1000) {
        errors.push(fieldError('message', 'LENGTH', 'Use at most 1000 characters.'))
    }
    if (assignmentType !== 'BROADCAST') {
        errors.push(fieldError('assignmentType', 'ENUM', 'Unsupported value.'))
    }
    if (assignedTo !== null) {
        errors.push(fieldError('assignedTo', 'REQUIRED', 'Nya förfrågningar får inte ha en vald mottagare.'))
    }
    if (sourceReportId !== null && !isId(sourceReportId)) {
        errors.push(fieldError('sourceReportId', 'TYPE', 'Must be a positive integer.'))
    }
    if (errors.length > 0) {
        return validationProblem(instance, errors)
    }

    if (sourceReportId !== null) {
        const source = reports.get(sourceReportId as number)
        if (!source || !isVisible(source, user)) {
            return problem(404, 'RESOURCE_NOT_FOUND', instance, 'The resource was not found.')
        }
    }

    const now = toInstant(Date.now())
    const created: MeasurementRequestResponse = {
        id: Math.max(0, ...measurementRequests.map((item) => item.id)) + 1,
        organizationId: user.organizationId,
        requestedBy: user.id,
        assignedTo: null,
        assignmentType: 'BROADCAST',
        sourceReportId: sourceReportId as number | null,
        resultReportId: null,
        latitude: body.latitude as number,
        longitude: body.longitude as number,
        message: message as string,
        status: 'PENDING',
        createdAt: now,
        updatedAt: now,
        completedAt: null,
    }
    measurementRequests.push(created)
    return json(201, created, { Location: `${API_PREFIX}/measurement-requests/${created.id}` })
}

// GET /measurement-requests/{id}
function getMeasurementRequest(rawId: string, user: MockUser, instance: string): Response {
    const item = findOwnRequest(rawId, user, instance)
    if (item instanceof Response) return item
    return isRequestVisible(item, user)
        ? json(200, item)
        : problem(404, 'RESOURCE_NOT_FOUND', instance, 'The resource was not found.')
}

// POST /measurement-requests/{id}/accept. The first one to accept a broadcast gets it. Everyone after that
// gets a 409 that does not say who, also a USER who can no longer read the request.
function acceptMeasurementRequest(rawId: string, user: MockUser, instance: string): Response {
    const item = findOwnRequest(rawId, user, instance)
    if (item instanceof Response) return item
    if (item.assignmentType === 'INDIVIDUAL' && item.assignedTo !== user.id) {
        return denyRequestAction(item, user, instance)
    }
    if (item.status !== 'PENDING') return wrongRequestState(instance)

    return json(200, changeRequest(item, { status: 'IN_PROGRESS', assignedTo: user.id }))
}

// POST /measurement-requests/{id}/cancel. The creator or an ADMIN, while PENDING or IN_PROGRESS.
function cancelMeasurementRequest(rawId: string, user: MockUser, instance: string): Response {
    const item = findOwnRequest(rawId, user, instance)
    if (item instanceof Response) return item
    if (item.requestedBy !== user.id && user.role !== 'ADMIN') {
        return denyRequestAction(item, user, instance)
    }
    if (item.status !== 'PENDING' && item.status !== 'IN_PROGRESS') return wrongRequestState(instance)

    return json(200, changeRequest(item, { status: 'CANCELLED' }))
}

// POST /measurement-requests/{id}/complete. The assigned user only, while IN_PROGRESS. Saves the report and
// completes the request together. The upload is checked first, as on the server.
async function completeMeasurementRequest(
    request: Request,
    rawId: string,
    user: MockUser,
    instance: string,
): Promise<Response> {
    const upload = await readReportUpload(request, instance)
    if (upload instanceof Response) return upload

    const item = findOwnRequest(rawId, user, instance)
    if (item instanceof Response) return item
    if (item.assignedTo !== user.id) return denyRequestAction(item, user, instance)
    if (item.status !== 'IN_PROGRESS') return wrongRequestState(instance)

    const report = storeReport(upload, user)
    const measurementRequest = changeRequest(item, {
        status: 'COMPLETED',
        resultReportId: report.id,
        completedAt: report.createdAt,
    })
    return json(201, { measurementRequest, report }, { Location: `${API_PREFIX}/reports/${report.id}` })
}

// Another organization's request is a 404, like one that does not exist.
function findOwnRequest(rawId: string, user: MockUser, instance: string): MeasurementRequestResponse | Response {
    const id = parseId(rawId)
    if (id === null) {
        return validationProblem(instance, [fieldError('id', 'TYPE', 'Must be a positive integer.')])
    }
    const item = measurementRequests.find(
        (candidate) => candidate.id === id && candidate.organizationId === user.organizationId,
    )
    return item ?? problem(404, 'RESOURCE_NOT_FOUND', instance, 'The resource was not found.')
}

// 403 for a request the user can see, otherwise 404 so its existence is not revealed.
function denyRequestAction(item: MeasurementRequestResponse, user: MockUser, instance: string): Response {
    return isRequestVisible(item, user)
        ? problem(403, 'ACCESS_DENIED', instance, 'Access is denied.')
        : problem(404, 'RESOURCE_NOT_FOUND', instance, 'The resource was not found.')
}

function wrongRequestState(instance: string): Response {
    return problem(409, 'INVALID_STATE_TRANSITION', instance, 'The request is not in a state that allows this.')
}

function changeRequest(
    item: MeasurementRequestResponse,
    changes: Partial<MeasurementRequestResponse>,
): MeasurementRequestResponse {
    return Object.assign(item, changes, { updatedAt: toInstant(Date.now()) })
}

// POST /agent/queries. AGENT and ADMIN only. Answers with a canned suggestion that cites the
// organization's three newest reports, so the chat can be tried without the AI service.
async function queryAgent(request: Request, user: MockUser, instance: string): Promise<Response> {
    if (user.role === 'USER') {
        return problem(403, 'ACCESS_DENIED', instance, 'Access is denied.')
    }
    if (!isJsonRequest(request)) {
        return problem(415, 'UNSUPPORTED_MEDIA_TYPE', instance, 'Content type must be application/json.')
    }

    const body = await request.json().catch(() => undefined)
    if (!isPlainObject(body) || Object.keys(body).some((key) => key !== 'question')) {
        return problem(400, 'INVALID_REQUEST', instance, 'Malformed request body.')
    }
    if (typeof body.question !== 'string' || !/\S/.test(body.question)) {
        return validationProblem(instance, [fieldError('question', 'BLANK', 'Question must not be blank.')])
    }

    const newest = [...reports.values()]
        .filter((stored) => isVisible(stored, user))
        .map((stored) => stored.report)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .slice(0, 3)

    return json(200, {
        answer:
            newest.length > 0
                ? `Det här är ett testsvar från mock-API:t. De senaste mätningarna visar upp till ${Math.max(...newest.map((report) => report.snowDepthCm))} cm snö. Kontrollera läget på plats innan du fattar beslut.`
                : 'Det här är ett testsvar från mock-API:t. Det finns inga mätningar att utgå från ännu.',
        reportIds: newest.map((report) => report.id),
        generatedAt: new Date().toISOString(),
    })
}

// Same organization. USER sees requests assigned to them and broadcasts that are still open;
// AGENT and ADMIN see every request in the organization.
function isRequestVisible(item: MeasurementRequestResponse, user: MockUser): boolean {
    if (item.organizationId !== user.organizationId) return false
    if (user.role !== 'USER') return true
    return item.assignedTo === user.id || (item.assignmentType === 'BROADCAST' && item.status === 'PENDING')
}

// Same organization, not deleted, and USER sees only their own reports.
function isVisible(stored: StoredReport, user: MockUser): boolean {
    return (
        stored.deletedAt === null &&
        stored.report.organizationId === user.organizationId &&
        (user.role !== 'USER' || stored.report.userId === user.id)
    )
}

function imageResponse(image: Blob): Response {
    return new Response(image, {
        status: 200,
        headers: { 'Content-Type': image.type, 'Cache-Control': 'private, no-store' },
    })
}

// Validation helpers

function validateNumber(value: unknown, field: string, min: number, max: number, errors: FieldError[]) {
    if (value === undefined || value === null) {
        errors.push(fieldError(field, 'REQUIRED', 'Value is required.'))
    } else if (typeof value !== 'number' || !Number.isFinite(value)) {
        errors.push(fieldError(field, 'TYPE', 'Must be a number.'))
    } else if (value < min || value > max) {
        errors.push(fieldError(field, 'RANGE', `Must be between ${min} and ${max}.`))
    }
}

function validateSnowDepth(value: unknown, field: string, errors: FieldError[]) {
    const before = errors.length
    validateNumber(value, field, 0, 9999.99, errors)
    if (errors.length === before && !hasAtMostTwoDecimals(value as number)) {
        errors.push(fieldError(field, 'DECIMAL_SCALE', 'Use at most two decimal places.'))
    }
}

// Rejects rather than rounds more than two decimals.
function hasAtMostTwoDecimals(value: number): boolean {
    return /^\d+(\.\d{1,2})?$/.test(String(value))
}

function parseId(text: string): number | null {
    if (!/^[1-9]\d*$/.test(text)) return null
    const id = Number(text)
    return Number.isSafeInteger(id) ? id : null
}

function parseIntegerParam(
    params: URLSearchParams,
    name: string,
    fallback: number,
    min: number,
    max: number,
    errors: FieldError[],
): number {
    const text = params.get(name)
    if (text === null) return fallback
    const value = /^\d+$/.test(text) ? Number(text) : NaN
    if (!Number.isSafeInteger(value) || value < min || value > max) {
        errors.push(fieldError(name, 'RANGE', `Must be an integer between ${min} and ${max}.`))
        return fallback
    }
    return value
}

function parseEnumParam<T extends string>(
    params: URLSearchParams,
    name: string,
    allowed: T[],
    errors: FieldError[],
): T | undefined {
    const text = params.get(name)
    if (text === null) return undefined
    if (!allowed.includes(text as T)) {
        errors.push(fieldError(name, 'ENUM', 'Unsupported value.'))
        return undefined
    }
    return text as T
}

function parseDecimal(text: string): number {
    return /^-?\d+(\.\d+)?$/.test(text) ? Number(text) : NaN
}

function parseDepthParam(params: URLSearchParams, name: string, errors: FieldError[]): number | undefined {
    const text = params.get(name)
    if (text === null) return undefined
    const value = parseDecimal(text)
    const before = errors.length
    validateSnowDepth(Number.isNaN(value) ? text : value, name, errors)
    return errors.length === before ? value : undefined
}

function parseInstantParam(params: URLSearchParams, name: string, errors: FieldError[]): number | undefined {
    const text = params.get(name)
    if (text === null) return undefined
    const time = /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(text) ? Date.parse(text) : NaN
    if (Number.isNaN(time)) {
        errors.push(fieldError(name, 'FORMAT', 'Must be an ISO 8601 UTC instant ending in Z.'))
        return undefined
    }
    return time
}

// west,south,east,north with inclusive bounds; crossing the date line is rejected.
function parseBbox(text: string | null, errors: FieldError[]): [number, number, number, number] | undefined {
    if (text === null) return undefined
    // Unlike depths, coordinates may use exponent notation: the client's String(number) gives e.g. "1e-7".
    const values = text.split(',').map((part) => (/^-?\d+(\.\d+)?(e[-+]?\d+)?$/i.test(part) ? Number(part) : NaN))
    if (values.length !== 4 || values.some((value) => !Number.isFinite(value))) {
        errors.push(fieldError('bbox', 'FORMAT', 'Use west,south,east,north.'))
        return undefined
    }
    const [west, south, east, north] = values
    const inRange =
        [west, east].every((lng) => lng >= -180 && lng <= 180) && [south, north].every((lat) => lat >= -90 && lat <= 90)
    if (!inRange || west > east || south > north) {
        errors.push(fieldError('bbox', 'RANGE', 'Coordinates out of range or not ordered.'))
        return undefined
    }
    return [west, south, east, north]
}

// Size limit, supported format and actual content, not only the declared type. null when the image is fine.
async function rejectImage(image: Blob, instance: string): Promise<Response | null> {
    if (image.size > MAX_IMAGE_BYTES) {
        return problem(413, 'IMAGE_TOO_LARGE', instance, 'The image exceeds 10000000 bytes.')
    }
    if (!IMAGE_TYPES.includes(image.type)) {
        return problem(415, 'UNSUPPORTED_MEDIA_TYPE', instance, 'The image must be JPEG, PNG or WebP.')
    }
    if ((await detectImageType(image)) !== image.type) {
        return problem(400, 'INVALID_IMAGE', instance, 'The image content is invalid.')
    }
    return null
}

async function detectImageType(image: Blob): Promise<string | null> {
    const bytes = new Uint8Array(await image.slice(0, 12).arrayBuffer())
    const ascii = (start: number, end: number) => String.fromCharCode(...bytes.slice(start, end))

    if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg'
    if (ascii(1, 4) === 'PNG' && bytes[0] === 0x89) return 'image/png'
    if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp'
    return null
}

// Response helpers

function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
    return new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json', ...headers },
    })
}

const statusTitles: Record<number, string> = {
    400: 'Bad Request',
    401: 'Unauthorized',
    403: 'Forbidden',
    404: 'Not Found',
    409: 'Conflict',
    413: 'Content Too Large',
    415: 'Unsupported Media Type',
    429: 'Too Many Requests',
    500: 'Internal Server Error',
    503: 'Service Unavailable',
}

function problem(status: number, code: string, instance: string, detail: string, errors?: FieldError[]): Response {
    const headers: Record<string, string> = { 'Content-Type': 'application/problem+json' }
    if (status === 401 && instance !== `${API_PREFIX}/auth/refresh` && instance !== `${API_PREFIX}/auth/logout`) {
        headers['WWW-Authenticate'] = 'Bearer'
    }
    const body = { type: 'about:blank', title: statusTitles[status], status, detail, instance, code, ...(errors && { errors }) }
    return new Response(JSON.stringify(body), { status, headers })
}

function validationProblem(instance: string, errors: FieldError[]): Response {
    return problem(400, 'VALIDATION_FAILED', instance, 'Request validation failed.', errors)
}

function fieldError(field: string, code: string, message: string): FieldError {
    return { field, code, message }
}

function isJsonRequest(request: Request): boolean {
    return (request.headers.get('Content-Type') ?? '').startsWith('application/json')
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

// ISO 8601 UTC without milliseconds, e.g. 2026-12-02T12:30:00Z.
function toInstant(time: number): string {
    return new Date(time).toISOString().replace(/\.\d{3}Z$/, 'Z')
}

// Network-like delay (~500 ms) that rejects like fetch when the request is aborted.
function simulateLatency(signal: AbortSignal): Promise<void> {
    return new Promise((resolve, reject) => {
        if (signal.aborted) {
            reject(signal.reason)
            return
        }
        const onAbort = () => {
            clearTimeout(timer)
            reject(signal.reason)
        }
        const timer = setTimeout(() => {
            signal.removeEventListener('abort', onAbort)
            resolve()
        }, MOCK_DELAY_MS)
        signal.addEventListener('abort', onAbort, { once: true })
    })
}

// Seed data around central Piteå.
// Covers DevUser's own reports, a colleague's reports (visible to AGENT/ADMIN only),
// another organization's report and a deleted report (never visible), and every AI status.
function seedReports() {
    const image = new Blob([PLACEHOLDER_PNG], { type: 'image/png' })
    const hoursAgo = (hours: number) => toInstant(Date.now() - hours * 60 * 60 * 1000)

    type Seed = {
        userId: number
        organizationId?: number
        latitude: number
        longitude: number
        snowDepthCm: number
        description: string | null
        ageHours: number
        aiStatus: AiStatus
        aiSurfaceType?: SurfaceType
        surfaceType?: SurfaceType
        // Corrected by its author this long ago.
        editedHoursAgo?: number
        deleted?: boolean
    }

    const seeds: Seed[] = [
        { userId: 7, latitude: 65.3172, longitude: 21.4794, snowDepthCm: 13, description: 'Snö på norrgående körfält.', ageHours: 1, aiStatus: 'PENDING' },
        { userId: 7, latitude: 65.3205, longitude: 21.4757, snowDepthCm: 4, description: null, ageHours: 3, aiStatus: 'COMPLETED', aiSurfaceType: 'SLUSH', surfaceType: 'SLUSH' },
        { userId: 7, latitude: 65.3130, longitude: 21.4819, snowDepthCm: 1, description: 'Halt vid övergångsstället.', ageHours: 6, aiStatus: 'COMPLETED', aiSurfaceType: 'WET_ASPHALT', surfaceType: 'ICE', editedHoursAgo: 4 },
        { userId: 7, latitude: 65.3225, longitude: 21.4740, snowDepthCm: 18, description: null, ageHours: 9, aiStatus: 'FAILED' },
        { userId: 12, latitude: 65.3244, longitude: 21.4661, snowDepthCm: 22, description: 'Plogvall vid busshållplatsen.', ageHours: 2, aiStatus: 'COMPLETED', aiSurfaceType: 'PACKED_SNOW' },
        { userId: 12, latitude: 65.3074, longitude: 21.4866, snowDepthCm: 8, description: null, ageHours: 5, aiStatus: 'PROCESSING' },
        { userId: 12, latitude: 65.3291, longitude: 21.4929, snowDepthCm: 15, description: 'Lös snö på cykelbanan.', ageHours: 20, aiStatus: 'COMPLETED', aiSurfaceType: 'LOOSE_SNOW', surfaceType: 'LOOSE_SNOW' },
        { userId: 12, latitude: 65.3180, longitude: 21.4699, snowDepthCm: 9, description: null, ageHours: 4, aiStatus: 'PENDING', deleted: true },
        { userId: 31, organizationId: 2, latitude: 65.3188, longitude: 21.4810, snowDepthCm: 30, description: null, ageHours: 1, aiStatus: 'PENDING' },
    ]

    for (const seed of seeds) {
        const createdAt = hoursAgo(seed.ageHours)
        const completed = seed.aiStatus === 'COMPLETED'
        // Every AI transition and the confirmation advance the version, as on the server.
        const aiTransitions = { PENDING: 0, PROCESSING: 1, COMPLETED: 2, FAILED: 2 }[seed.aiStatus]
        const version = aiTransitions + (seed.surfaceType ? 1 : 0) + (seed.editedHoursAgo ? 1 : 0)
        const report: ReportResponse = {
            id: nextReportId++,
            organizationId: seed.organizationId ?? 1,
            userId: seed.userId,
            latitude: seed.latitude,
            longitude: seed.longitude,
            snowDepthCm: seed.snowDepthCm,
            description: seed.description,
            surfaceType: seed.surfaceType ?? null,
            confirmedAt: seed.surfaceType ? hoursAgo(seed.ageHours - 0.5) : null,
            aiStatus: seed.aiStatus,
            aiSurfaceType: completed ? (seed.aiSurfaceType ?? 'UNKNOWN') : null,
            aiAnalysis: completed ? 'Mock analysis of the road surface.' : null,
            aiModel: completed ? 'mock-model' : null,
            aiAnalyzedAt: completed ? hoursAgo(seed.ageHours - 0.25) : null,
            createdAt,
            updatedAt: version > 0 ? hoursAgo(seed.editedHoursAgo ?? seed.ageHours - 0.5) : createdAt,
            editedAt: seed.editedHoursAgo ? hoursAgo(seed.editedHoursAgo) : null,
            version,
        }
        reports.set(report.id, { report, image, deletedAt: seed.deleted ? hoursAgo(1) : null })
    }
}

// Measurement requests in all four districts. DevUser, DevAgent and DevAdmin each have some in different
// states, created by different people, so every rule for seeing, accepting and cancelling can be tried.
// One belongs to another organization (never visible).
function seedMeasurementRequests() {
    const hoursAgo = (hours: number) => toInstant(Date.now() - hours * 60 * 60 * 1000)

    type Seed = {
        organizationId?: number
        requestedBy: number
        assignedTo: number | null
        assignmentType: AssignmentType
        status: MeasurementRequestStatus
        latitude: number
        longitude: number
        message: string
        ageHours: number
        sourceReportId?: number
        resultReportId?: number
    }

    const seeds: Seed[] = [
        // Piteå stadsdistrikt
        { requestedBy: 8, assignedTo: null, assignmentType: 'BROADCAST', status: 'PENDING', latitude: 65.3244, longitude: 21.4661, message: 'Mät snödjupet vid busshållplatsen innan skolstart.', ageHours: 1, sourceReportId: 5 },
        { requestedBy: 8, assignedTo: 7, assignmentType: 'BROADCAST', status: 'COMPLETED', latitude: 65.3205, longitude: 21.4757, message: 'Mät vid Storgatan.', ageHours: 5, resultReportId: 2 },
        { requestedBy: 9, assignedTo: 8, assignmentType: 'INDIVIDUAL', status: 'PENDING', latitude: 65.3172, longitude: 21.4794, message: 'Kontrollera läget i centrum efter plogningen.', ageHours: 2, sourceReportId: 1 },
        { requestedBy: 8, assignedTo: 12, assignmentType: 'INDIVIDUAL', status: 'IN_PROGRESS', latitude: 65.3265, longitude: 21.48, message: 'Ny mätning efter plogning.', ageHours: 3 },
        // Piteå landsdistrikt
        { requestedBy: 8, assignedTo: 7, assignmentType: 'INDIVIDUAL', status: 'PENDING', latitude: 65.347, longitude: 21.39, message: 'Kontrollera cykelvägen i Öjebyn.', ageHours: 2 },
        { requestedBy: 14, assignedTo: 9, assignmentType: 'INDIVIDUAL', status: 'IN_PROGRESS', latitude: 65.36, longitude: 21.2, message: 'Mät vid vägkorsningen.', ageHours: 6 },
        // Norrfjärden
        { requestedBy: 11, assignedTo: null, assignmentType: 'BROADCAST', status: 'PENDING', latitude: 65.4201, longitude: 21.4946, message: 'Hur mycket snö ligger det vid kyrkan?', ageHours: 4 },
        { requestedBy: 9, assignedTo: 7, assignmentType: 'INDIVIDUAL', status: 'CANCELLED', latitude: 65.43, longitude: 21.5, message: 'Behövs inte längre.', ageHours: 26 },
        // Hortlax
        { requestedBy: 11, assignedTo: 7, assignmentType: 'INDIVIDUAL', status: 'IN_PROGRESS', latitude: 65.288, longitude: 21.405, message: 'Mät snödjupet på vägen mot Hortlax.', ageHours: 3 },
        { organizationId: 2, requestedBy: 31, assignedTo: null, assignmentType: 'BROADCAST', status: 'PENDING', latitude: 65.318, longitude: 21.482, message: 'Annan organisation.', ageHours: 1 },
    ]

    seeds.forEach(({ ageHours, ...seed }, index) => {
        const createdAt = hoursAgo(ageHours)
        const completedAt = seed.status === 'COMPLETED' ? hoursAgo(ageHours - 1) : null
        measurementRequests.push({
            organizationId: 1,
            sourceReportId: null,
            resultReportId: null,
            ...seed,
            id: index + 1,
            createdAt,
            updatedAt: completedAt ?? createdAt,
            completedAt,
        })
    })
}
