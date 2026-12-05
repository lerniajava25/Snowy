// User endpoints (owner: developer 4). All requests go through the shared client in services/api.ts.
import type { CurrentUserResponse, Role } from '../types/api'
import { isSafeIntegerAtLeast, readJson, sendAuthorized } from './api'

const ROLES: Role[] = ['USER', 'AGENT', 'ADMIN']

// GET /users/me. The current identity, role and organization according to the server.
export async function fetchCurrentUser(signal?: AbortSignal): Promise<CurrentUserResponse> {
    const response = await sendAuthorized('/users/me', { signal })
    return readJson(response, isCurrentUserResponse)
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
