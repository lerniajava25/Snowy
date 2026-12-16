import { act } from '@testing-library/react'

// jsdom has no layout and no matchMedia. This stand-in answers the (min-width: …px) queries the app uses from a
// width that a test chooses; every other query does not match.
const PHONE_WIDTH = 390
const WIDE_WIDTH = 1280

let width = PHONE_WIDTH
const listeners = new Set<() => void>()

function matches(query: string): boolean {
    const minWidth = /\(min-width: (\d+)px\)/.exec(query)
    return minWidth !== null && width >= Number(minWidth[1])
}

export function installMatchMedia() {
    window.matchMedia = (query: string) =>
        ({
            media: query,
            get matches() {
                return matches(query)
            },
            addEventListener: (_: string, listener: () => void) => listeners.add(listener),
            removeEventListener: (_: string, listener: () => void) => listeners.delete(listener),
        }) as unknown as MediaQueryList
}

// Before rendering, or while a page is shown to resize the window. Every test starts narrow.
export function setScreen(size: 'narrow' | 'wide') {
    width = size === 'wide' ? WIDE_WIDTH : PHONE_WIDTH
    act(() => listeners.forEach((listener) => listener()))
}

export function resetScreen() {
    width = PHONE_WIDTH
}
