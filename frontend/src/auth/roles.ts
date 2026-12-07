import { useSyncExternalStore } from 'react'
import type { Role } from '../types/api'
import { getCurrentUser, subscribeToSession } from './session'

export type UserRole = Role

// Roles are hierarchical: AGENT inherits USER, ADMIN inherits AGENT.
const roleRank: Record<UserRole, number> = {
    USER: 1,
    AGENT: 2,
    ADMIN: 3,
}

export function hasRole(current: UserRole | null, required: UserRole): boolean {
    return current !== null && roleRank[current] >= roleRank[required]
}

function getCurrentRole(): UserRole | null {
    return getCurrentUser()?.role ?? null
}

// Role of the signed-in user from GET /users/me, or null when signed out.
// Hiding UI is never security: the backend enforces every permission.
export function useCurrentUserRole(): UserRole | null {
    return useSyncExternalStore(subscribeToSession, getCurrentRole)
}
