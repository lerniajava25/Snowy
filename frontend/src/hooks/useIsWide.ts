import { useSyncExternalStore } from 'react'

// Same breakpoint as the board's CSS (requests.css, AppLayout.css).
const WIDE_QUERY = '(min-width: 768px)'

// matchMedia is called here and not when the module loads, so importing the hook works outside a browser.
function subscribe(listener: () => void) {
    const query = window.matchMedia(WIDE_QUERY)
    query.addEventListener('change', listener)
    return () => query.removeEventListener('change', listener)
}

function getSnapshot(): boolean {
    return window.matchMedia(WIDE_QUERY).matches
}

// Room for the Uppdrag board's three columns. CSS alone is not enough: the narrow layout has tabs, the wide has not.
export function useIsWide(): boolean {
    return useSyncExternalStore(subscribe, getSnapshot)
}
