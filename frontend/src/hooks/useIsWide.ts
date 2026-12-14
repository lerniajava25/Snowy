import { useSyncExternalStore } from 'react'

// Same breakpoint as the board's CSS (requests.css, AppLayout.css).
const query = window.matchMedia('(min-width: 768px)')

function subscribe(listener: () => void) {
    query.addEventListener('change', listener)
    return () => query.removeEventListener('change', listener)
}

// Room for the Uppdrag board's three columns. CSS alone is not enough: the narrow layout has tabs, the wide has not.
export function useIsWide(): boolean {
    return useSyncExternalStore(subscribe, () => query.matches)
}
