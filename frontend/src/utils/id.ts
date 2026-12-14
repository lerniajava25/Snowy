import type { Id } from '../types/api'

// An ID from the address bar. null for anything that cannot be one.
export function parseId(text: string | undefined): Id | null {
    if (!text || !/^\d+$/.test(text)) return null
    const id = Number(text)
    return Number.isSafeInteger(id) && id >= 1 ? id : null
}
