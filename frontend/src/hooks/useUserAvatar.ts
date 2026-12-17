import { useEffect, useState } from 'react'
import { revokeObjectUrl } from '../services/api'
import { acquireSlot } from '../services/imageSlots'
import { getUserAvatar } from '../services/users'
import type { Id, Instant, UserResponse } from '../types/api'

type Loaded = { id: Id; updatedAt: Instant; url: string }

// Another user's picture as a blob URL (admins only), or null when there is none, it is not loaded yet or it
// could not be fetched; the initials are shown then. Pass visible = false to wait, e.g. for a row off screen.
// Fetched again only when the picture changes, not when the user is saved with another role.
export function useUserAvatar(user: UserResponse | null, visible = true): string | null {
    const [loaded, setLoaded] = useState<Loaded | null>(null)
    const id = user?.id ?? null
    const updatedAt = user?.avatarUpdatedAt ?? null

    useEffect(() => {
        if (!visible || id === null || updatedAt === null) return

        const controller = new AbortController()
        let objectUrl: string | null = null
        let release: (() => void) | null = null

        acquireSlot(controller.signal)
            .then((releaseSlot) => {
                release = releaseSlot
                return getUserAvatar(id, controller.signal)
            })
            .then((url) => {
                if (controller.signal.aborted) {
                    revokeObjectUrl(url)
                    return
                }
                objectUrl = url
                setLoaded({ id, updatedAt, url })
            })
            // The initials are shown instead; the page works without the picture.
            .catch(() => {})
            .finally(() => release?.())

        return () => {
            controller.abort()
            release?.()
            if (objectUrl) {
                revokeObjectUrl(objectUrl)
                // Coming back to the same user must not show the revoked picture.
                setLoaded(null)
            }
        }
    }, [id, updatedAt, visible])

    return loaded !== null && loaded.id === id && loaded.updatedAt === updatedAt ? loaded.url : null
}
