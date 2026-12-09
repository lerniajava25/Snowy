// User endpoints (owner: developer 4). All requests go through the shared client in services/api.ts.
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
import { isPage, isSafeIntegerAtLeast, readJson, sendAuthorized } from './api'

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

// GET /users. The first page of users in the current administrator's organization.
export async function listUsers(signal?: AbortSignal): Promise<UserPage> {
    const response = await sendAuthorized('/users?page=0&size=20&sort=createdAt,desc', { signal })
    return readJson(response, isUserPage)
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
