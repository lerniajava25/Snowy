import type { Id } from '../../types/api'

type MapParams = { uppdrag?: Id | null; omrade?: string | null }

// The search params with ?uppdrag= and ?omrade= changed as given: null removes one, and one left out is kept, like
// all other params. Both in one update, since two in a row would overwrite each other.
export function withMapParams(change: MapParams) {
    return (current: URLSearchParams) => {
        const next = new URLSearchParams(current)
        for (const [name, value] of Object.entries(change)) {
            if (value === null) next.delete(name)
            else if (value !== undefined) next.set(name, String(value))
        }
        return next
    }
}
