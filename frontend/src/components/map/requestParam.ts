import type { Id } from '../../types/api'

// The search params with ?uppdrag= set to id, or without it for null. Other params are kept.
export function withRequest(id: Id | null) {
    return (current: URLSearchParams) => {
        const next = new URLSearchParams(current)
        if (id === null) next.delete('uppdrag')
        else next.set('uppdrag', String(id))
        return next
    }
}
