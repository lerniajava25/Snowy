import { useEffect, useRef, useState } from 'react'
import { revokeObjectUrl } from '../services/api'
import { getOwnAvatar } from '../services/users'
import type { CurrentUserResponse } from '../types/api'

// The signed-in user's picture as a blob URL, or null when there is none or it could not be fetched (failed).
// Fetched again whenever the session user changes (e.g. after an upload); the earlier picture stays until then.
export function useOwnAvatar(user: CurrentUserResponse | null): { url: string | null; failed: boolean } {
    const [url, setUrl] = useState<string | null>(null)
    const [failed, setFailed] = useState(false)
    const urlRef = useRef<string | null>(null)
    const hasAvatar = Boolean(user?.avatarUpdatedAt)

    useEffect(() => {
        if (!hasAvatar) return
        const controller = new AbortController()

        function show(next: string | null) {
            if (urlRef.current) revokeObjectUrl(urlRef.current)
            urlRef.current = next
            setUrl(next)
            setFailed(next === null)
        }

        getOwnAvatar(controller.signal)
            .then((next) => {
                if (controller.signal.aborted) revokeObjectUrl(next)
                else show(next)
            })
            // The initials are shown instead; the page works without the picture.
            .catch(() => {
                if (!controller.signal.aborted) show(null)
            })
        return () => controller.abort()
    }, [user, hasAvatar])

    useEffect(
        () => () => {
            if (urlRef.current) revokeObjectUrl(urlRef.current)
            urlRef.current = null
        },
        [],
    )

    return hasAvatar ? { url, failed } : { url: null, failed: false }
}
