import { useCallback, useEffect, useState } from 'react'
import { ApiError, revokeObjectUrl } from '../services/api'
import { acquireSlot } from '../services/imageSlots'
import { getUserAvatar } from '../services/users'
import type { Id, Instant, UserResponse } from '../types/api'

type Loaded = { id: Id; updatedAt: Instant; url: string }
type Failure = { id: Id; updatedAt: Instant; run: number }

// Another user's picture as a blob URL (admins only), or null when there is none, it is not loaded yet or it
// could not be fetched (failed); the initials are shown then. Pass visible = false to wait, e.g. for a row off screen.
// Fetched again only when the picture changes, not when the user is saved with another role.
export function useUserAvatar(user: UserResponse | null, visible = true): {
    url: string | null
    failed: boolean
    retrying: boolean
    retry: () => void
} {
    const [loaded, setLoaded] = useState<Loaded | null>(null)
    const [failure, setFailure] = useState<Failure | null>(null)
    const [run, setRun] = useState(0)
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
                setFailure(null)
            })
            .catch((error: unknown) => {
                if (controller.signal.aborted) return
                // 404: the picture or the user is gone, so there is nothing to try again.
                // 401: the session has ended and RequireAuth shows the login page.
                const final = error instanceof ApiError && (error.status === 404 || error.status === 401)
                setFailure(final ? null : { id, updatedAt, run })
            })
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
    }, [id, updatedAt, visible, run])

    const retry = useCallback(() => setRun((current) => current + 1), [])
    const isCurrent = (result: Loaded | Failure | null) => result?.id === id && result.updatedAt === updatedAt
    const failed = isCurrent(failure)

    return {
        url: isCurrent(loaded) ? (loaded?.url ?? null) : null,
        failed,
        retrying: failed && failure?.run !== run,
        retry,
    }
}
