// User endpoints (owner: developer 4). All requests go through the shared client in services/api.ts.
import { getAccessToken, setCurrentUser } from '../auth/session'
import type {
    ChangeOwnPasswordRequest,
    CreateUserRequest,
    CurrentUserResponse,
    Id,
    Role,
    UpdateUserRequest,
    UserPage,
    UserResponse,
} from '../types/api'
import {
    ApiError,
    createSessionObjectUrl,
    isMockApi,
    isPage,
    isSafeIntegerAtLeast,
    readJson,
    sendAuthorized,
} from './api'

const ROLES: Role[] = ['USER', 'AGENT', 'ADMIN']

// GET /users/me. The current identity, role and organization according to the server.
export async function fetchCurrentUser(signal?: AbortSignal): Promise<CurrentUserResponse> {
    const response = await sendAuthorized('/users/me', { signal })
    return readJson(response, isCurrentUserResponse)
}

// PUT /users/me/password. The backend returns 204 with no response body.
export async function changeOwnPassword(request: ChangeOwnPasswordRequest): Promise<void> {
    await sendAuthorized('/users/me/password', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(request),
    })
}

// Profile picture: PROPOSED – not in docs/api-contract.md, needs developer 4 (Marie).
// GET /users/me/avatar returns the image, PUT adds or replaces it. Only the user's own picture.

// The endpoints exist only on a server that sends avatarUpdatedAt (null counts). Check this before offering
// or requesting anything below, so a backend without them is never called.
export function isAvatarSupported(user: CurrentUserResponse): boolean {
    return user.avatarUpdatedAt !== undefined
}

// Returned as a local blob URL, like report images. The caller must call revokeObjectUrl(url).
export async function getOwnAvatar(signal?: AbortSignal): Promise<string> {
    const sessionToken = getAccessToken()
    const response = await sendAuthorized('/users/me/avatar', { signal, cache: 'no-store' })
    return createSessionObjectUrl(await response.blob(), sessionToken)
}

// Multipart with exactly one image part. The session user is updated from the response.
export async function uploadOwnAvatar(image: File): Promise<void> {
    const sessionToken = getAccessToken()
    const body = new FormData()
    body.append('image', image, image.name)
    const response = await sendAuthorized('/users/me/avatar', { method: 'PUT', body })
    const user = await readJson(response, isCurrentUserResponse)
    // A reply that arrives after logout must not bring the user back.
    if (getAccessToken() === sessionToken) setCurrentUser(user)
}

export type UserSort =
    | 'createdAt,asc'
    | 'createdAt,desc'
    | 'id,asc'
    | 'id,desc'
    | 'email,asc'
    | 'email,desc'
    | 'lastName,asc'
    | 'lastName,desc'

// Query parameters of GET /users. All are optional.
export type ListUsersParams = {
    // Zero-based, default 0.
    page?: number
    // 1..100, default 20.
    size?: number
    // Default createdAt,desc.
    sort?: UserSort
    // Only active (true) or inactive (false) accounts.
    enabled?: boolean
}

// GET /users. One page of users in the current administrator's organization.
export async function listUsers(params: ListUsersParams = {}, signal?: AbortSignal): Promise<UserPage> {
    const query = new URLSearchParams()
    for (const [key, value] of Object.entries(params)) {
        if (value !== undefined) query.set(key, String(value))
    }
    const text = query.toString()
    const response = await sendAuthorized(`/users${text ? `?${text}` : ''}`, { signal })
    return readJson(response, isUserPage)
}

// Requests every page, like listAllReports: page 0 is never assumed to be everything.
// Offset pagination can repeat a user when others are created meanwhile, so results are deduplicated by ID.
export async function listAllUsers(signal?: AbortSignal): Promise<UserResponse[]> {
    const usersById = new Map<Id, UserResponse>()

    for (let page = 0; ; page++) {
        // Sorted by ID, which never changes, so a rename meanwhile cannot move a user to another page.
        // The admin page sorts by name for display.
        const result = await listUsers({ page, size: 100, sort: 'id,asc' }, signal)
        for (const user of result.items) {
            usersById.set(user.id, user)
        }
        if (result.items.length === 0 || page + 1 >= result.totalPages) {
            break
        }
    }

    return [...usersById.values()]
}

// GET /users/{id}.
// TEMPORARY until GET /users/{id} exists on the backend: finds the user in the full list instead.
// When the endpoint is merged, replace the body with:
//   return readJson(await sendAuthorized(`/users/${id}`, { signal }), isUserResponse)
export async function getUser(id: Id, signal?: AbortSignal): Promise<UserResponse> {
    const user = (await listAllUsers(signal)).find((candidate) => candidate.id === id)
    if (!user) {
        throw new ApiError(404, { code: 'RESOURCE_NOT_FOUND' })
    }
    return user
}

// PROPOSED – not in docs/api-contract.md, needs developer 4 (Marie).
// DELETE /users/{id}, 204. Answered by the mock only; the real backend is never called for it, so the
// UI checks userDeleteAvailable first. The contract lists permanent deletion as an MVP exclusion.
export const userDeleteAvailable = isMockApi

export async function deleteUser(id: Id): Promise<void> {
    if (!userDeleteAvailable) {
        throw new Error('DELETE /users/{id} is not in the API contract')
    }
    await sendAuthorized(`/users/${id}`, { method: 'DELETE' })
}

// POST /users. The organization is assigned by the backend from the current administrator.
export async function createUser(request: CreateUserRequest): Promise<UserResponse> {
    const response = await sendAuthorized('/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(request),
    })
    return readJson(response, isUserResponse)
}

// PATCH /users/{id}. Only provided fields are updated by the backend.
export async function updateUser(id: Id, request: UpdateUserRequest): Promise<UserResponse> {
    const response = await sendAuthorized(`/users/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(request),
    })
    return readJson(response, isUserResponse)
}

function isUserPage(data: unknown): data is UserPage {
    return isPage(data, isUserResponse)
}

function isUserResponse(data: unknown): data is UserResponse {
    if (typeof data !== 'object' || data === null) return false
    const user = data as Record<string, unknown>

    return (
        isSafeIntegerAtLeast(user.id, 1) &&
        isSafeIntegerAtLeast(user.organizationId, 1) &&
        typeof user.email === 'string' &&
        typeof user.firstName === 'string' &&
        typeof user.lastName === 'string' &&
        ROLES.includes(user.role as Role) &&
        typeof user.enabled === 'boolean' &&
        typeof user.createdAt === 'string' &&
        typeof user.updatedAt === 'string'
    )
}

function isCurrentUserResponse(data: unknown): data is CurrentUserResponse {
    if (typeof data !== 'object' || data === null) return false
    const user = data as Record<string, unknown>
    const organization = user.organization as Record<string, unknown> | null

    return (
        isSafeIntegerAtLeast(user.id, 1) &&
        typeof user.email === 'string' &&
        typeof user.firstName === 'string' &&
        typeof user.lastName === 'string' &&
        ROLES.includes(user.role as Role) &&
        typeof organization === 'object' &&
        organization !== null &&
        isSafeIntegerAtLeast(organization.id, 1) &&
        typeof organization.name === 'string'
    )
}
