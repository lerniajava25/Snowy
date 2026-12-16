import { useState } from 'react'
import type { useGeolocation } from './useGeolocation'

// What the map shows about the user's position: still waiting, missing (and why) or not updated, also while
// "Försök igen" runs.
export function useLocationRetry(location: ReturnType<typeof useGeolocation>) {
    const { position } = location
    // The location state the user pressed "Försök igen" from, while that retry runs. The sheet and its
    // banner stay as they were (only the button shows progress), so nothing flickers. 'ok' is a retry from
    // the outside card, which shows no banner. null otherwise.
    const [retryFrom, setRetryFrom] = useState<'denied' | 'unavailable' | 'stale' | 'ok' | null>(null)
    // The retry has ended (ok, denied or unavailable): React's "adjust state while rendering" pattern.
    if (retryFrom !== null && location.status !== 'loading') {
        setRetryFrom(null)
    }

    // Only the first location attempt shows the skeleton. A retry the user started keeps the current sheet.
    const loadingPosition = location.status === 'loading' && !position && retryFrom === null
    // A retry failed or is running while an older position is known (the short banner over the map).
    const positionNotUpdated =
        position !== null && (location.status === 'unavailable' || (retryFrom === 'stale' && location.status === 'loading'))
    // No position: why, shown in the sheet. During a retry the banner that was shown stays.
    let locationIssue: 'denied' | 'unavailable' | null = null
    if (location.status === 'denied' || retryFrom === 'denied') locationIssue = 'denied'
    else if ((location.status === 'unavailable' && !position) || retryFrom === 'unavailable') locationIssue = 'unavailable'

    function startRetry() {
        if (location.status === 'denied') setRetryFrom('denied')
        else if (!position) setRetryFrom('unavailable')
        else setRetryFrom(location.status === 'unavailable' ? 'stale' : 'ok')
        location.retry?.()
    }

    return { retryFrom, loadingPosition, positionNotUpdated, locationIssue, startRetry }
}
