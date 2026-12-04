export type UserRole = 'USER' | 'AGENT' | 'ADMIN'

// Roles are hierarchical: AGENT inherits USER, ADMIN inherits AGENT.
const roleRank: Record<UserRole, number> = {
    USER: 1,
    AGENT: 2,
    ADMIN: 3,
}

export function hasRole(current: UserRole | null, required: UserRole): boolean {
    return current !== null && roleRank[current] >= roleRank[required]
}

// Placeholder until authentication exists. It will return the role of the signed-in user
// (from GET /users/me). Until then nobody is signed in, so role-specific UI stays hidden.
// Hiding UI is never security: the backend enforces every permission.
export function useCurrentUserRole(): UserRole | null {
    return null
}
