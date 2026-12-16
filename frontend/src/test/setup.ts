import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import { afterEach, vi } from 'vitest'
import { clearAccessToken } from '../auth/session'
import { installMatchMedia, resetScreen } from './matchMedia'

afterEach(() => {
    // Without Vitest globals, Testing Library cannot unmount after each test by itself.
    cleanup()
    // The session lives in module memory: the next test must not inherit a signed-in user.
    clearAccessToken()
    resetScreen()
})

// jsdom has no matchMedia. Screens are narrow (a phone) unless a test calls setScreen('wide').
installMatchMedia()

// jsdom has no object URLs; the report flow makes one for the photo preview.
URL.createObjectURL = vi.fn(() => 'blob:test-photo')
URL.revokeObjectURL = vi.fn()

// jsdom has no IntersectionObserver; photo thumbnails use it to load only when visible. Here they never become
// visible, which is enough for tests that do not look at the images.
window.IntersectionObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
    takeRecords() {
        return []
    }
} as unknown as typeof IntersectionObserver

// jsdom does not implement scrolling; the report flow scrolls to the top on every step.
window.scrollTo = vi.fn() as typeof window.scrollTo
// The AI chat keeps the newest message in view, and the area search the option chosen with the arrow keys.
Element.prototype.scrollIntoView = vi.fn()

// jsdom knows <dialog> but cannot open or close it; the confirm dialogs use both.
HTMLDialogElement.prototype.showModal = function () {
    this.open = true
}
HTMLDialogElement.prototype.close = function () {
    this.open = false
}
