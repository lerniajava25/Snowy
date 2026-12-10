import { useEffect, useEffectEvent } from 'react'
import { flushSync } from 'react-dom'

// Movement before a press counts as a drag, so taps are left alone.
const DRAG_SLOP = 6
// Close when dragged further than this share of the sheet's height...
const CLOSE_FRACTION = 0.3
// ...or when released while moving down faster than this (px/ms).
const FLICK_VELOCITY = 0.5
// Upward drag that expands a collapsed sheet.
const EXPAND_DISTANCE = 40
// Velocity is measured over the last part of the gesture.
const VELOCITY_WINDOW_MS = 100
// The most a blocked downward drag (collapsed sheet) moves the sheet: a hint of resistance.
// The sheet never moves up, so no gap opens between it and the bottom nav.
const MAX_RESISTANCE = 16
const ANIMATION = 'transform 220ms cubic-bezier(0.2, 0.8, 0.2, 1)'
const ANIMATION_FALLBACK_MS = 300
// A drag never starts on these, so taps on them keep working.
const INTERACTIVE = 'a, button, input, select, textarea, label, [role="button"]'

type DragToCloseOptions = {
    sheet: HTMLElement | null
    // The sheet's scrolling list: a downward pull starts a drag only when it is scrolled to the top.
    scroll: HTMLElement | null
    // Where a pointer drag may start (grabber and header). These need touch-action: none in CSS.
    handleSelector: string
    // Called after the close animation. Without it, the sheet cannot be dragged down.
    onClose?: () => void
    // Called when a collapsed sheet is dragged up. Without it, dragging up does nothing.
    onExpand?: () => void
    // What onClose closes, e.g. the open place. If it changes during the close animation (another
    // place was opened), the close is dropped and the new content slides back in.
    closeKey?: unknown
}

type Sample = { time: number; y: number }

type Drag = {
    source: 'pointer' | 'touch'
    pointerId: number | null
    startX: number
    startY: number
    samples: Sample[]
    active: boolean
    // What the sheet showed when the drag started (DragToCloseOptions.closeKey). If that changes while
    // dragging, e.g. another place is opened with the keyboard, the drag is dropped and nothing is closed.
    closeKey: unknown
}

function prefersReducedMotion() {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

// iOS-style drag to close for a bottom sheet, with Pointer Events and transforms only.
// The grabber and header use Pointer Events. The scrolling list uses touch events instead: once a
// browser starts scrolling a list it cancels the pointer, and Safari has no touch-action: pan-down,
// so a non-passive touchmove is the only way to take over a pull-down at the top of the list.
export function useDragToClose({ sheet, scroll, handleSelector, onClose, onExpand, closeKey }: DragToCloseOptions) {
    const mode = useEffectEvent(() => ({ canClose: onClose !== undefined, canExpand: onExpand !== undefined, closeKey }))
    const close = useEffectEvent(() => onClose?.())
    const expand = useEffectEvent(() => onExpand?.())

    useEffect(() => {
        if (!sheet) return
        const sheetElement = sheet
        let drag: Drag | null = null
        let cancelAnimation: (() => void) | null = null

        function setOffset(dy: number) {
            if (dy <= 0) {
                sheetElement.style.transform = ''
                return
            }
            const offset = mode().canClose ? dy : Math.min(Math.sqrt(dy) * 2, MAX_RESISTANCE)
            sheetElement.style.transform = offset ? `translateY(${offset}px)` : ''
        }

        function animateTo(transform: string, done?: () => void) {
            cancelAnimation?.()
            if (prefersReducedMotion()) {
                sheetElement.style.transition = ''
                sheetElement.style.transform = transform
                done?.()
                return
            }
            sheetElement.style.transition = ANIMATION
            sheetElement.style.transform = transform
            const finish = () => {
                cancelAnimation?.()
                done?.()
            }
            const onEnd = (event: TransitionEvent) => {
                if (event.target === sheetElement && event.propertyName === 'transform') finish()
            }
            const timer = window.setTimeout(finish, ANIMATION_FALLBACK_MS)
            sheetElement.addEventListener('transitionend', onEnd)
            cancelAnimation = () => {
                cancelAnimation = null
                window.clearTimeout(timer)
                sheetElement.removeEventListener('transitionend', onEnd)
                sheetElement.style.transition = ''
            }
        }

        function start(source: Drag['source'], x: number, y: number, time: number, pointerId: number | null) {
            drag = { source, pointerId, startX: x, startY: y, samples: [{ time, y }], active: false, closeKey: mode().closeKey }
        }

        // The sheet shows something else than when the drag started.
        function contentChanged(current: Drag) {
            return mode().closeKey !== current.closeKey
        }

        function move(y: number, time: number) {
            if (!drag) return
            if (contentChanged(drag)) {
                const wasActive = drag.active
                drag = null
                sheetElement.style.willChange = ''
                if (wasActive) animateTo('')
                return
            }
            drag.samples.push({ time, y })
            if (drag.samples.length > 30) drag.samples.shift()
            const dy = y - drag.startY
            if (!drag.active) {
                if (Math.abs(dy) < DRAG_SLOP) return
                drag.active = true
                cancelAnimation?.()
                sheetElement.style.willChange = 'transform'
            }
            setOffset(dy)
        }

        // time: when the finger or pointer was lifted, so a drag that stopped and was held is not a flick.
        function release(cancelled: boolean, time: number) {
            const ended = drag
            drag = null
            if (!ended?.active) return
            sheetElement.style.willChange = ''
            if (cancelled || contentChanged(ended)) {
                animateTo('')
                return
            }

            const last = ended.samples[ended.samples.length - 1]
            // The velocity window ends at release: holding still before letting go counts as no speed.
            const end: Sample = { time: Math.max(time, last.time), y: last.y }
            const first = ended.samples.find((sample) => end.time - sample.time <= VELOCITY_WINDOW_MS) ?? end
            const velocity = end.time > first.time ? (end.y - first.y) / (end.time - first.time) : 0
            const dy = last.y - ended.startY
            const { canClose, canExpand } = mode()

            if (canClose && dy > 0 && (dy > sheetElement.offsetHeight * CLOSE_FRACTION || velocity > FLICK_VELOCITY)) {
                animateTo('translateY(100%)', () => {
                    // Render the next sheet content now, then let it slide up into place. If something else
                    // was opened meanwhile, it is not closed: it just slides in.
                    if (!contentChanged(ended)) flushSync(close)
                    sheetElement.style.transform = prefersReducedMotion() ? '' : 'translateY(100%)'
                    void sheetElement.offsetHeight
                    animateTo('')
                })
            } else if (canExpand && dy < 0 && (dy < -EXPAND_DISTANCE || velocity < -FLICK_VELOCITY)) {
                flushSync(expand)
                animateTo('')
            } else {
                animateTo('')
            }
        }

        // Grabber and header.
        function onPointerDown(event: PointerEvent) {
            if (drag || !event.isPrimary || (event.pointerType === 'mouse' && event.button !== 0)) return
            const target = event.target as Element
            if (!target.closest(handleSelector) || target.closest(INTERACTIVE)) return
            const { canClose, canExpand } = mode()
            if (!canClose && !canExpand) return
            start('pointer', event.clientX, event.clientY, event.timeStamp, event.pointerId)
            sheetElement.setPointerCapture(event.pointerId)
        }

        function onPointerMove(event: PointerEvent) {
            if (drag?.source === 'pointer' && event.pointerId === drag.pointerId) move(event.clientY, event.timeStamp)
        }

        function onPointerEnd(event: PointerEvent) {
            if (drag?.source === 'pointer' && event.pointerId === drag.pointerId) release(event.type === 'pointercancel', event.timeStamp)
        }

        // Scrolling list: only a downward pull while it is scrolled to the top.
        function onTouchStart(event: TouchEvent) {
            if (drag || !scroll || event.touches.length !== 1 || !mode().canClose) return
            if ((event.target as Element).closest(handleSelector)) return
            if (scroll.scrollTop > 0) return
            const touch = event.touches[0]
            start('touch', touch.clientX, touch.clientY, event.timeStamp, null)
        }

        function onTouchMove(event: TouchEvent) {
            if (drag?.source !== 'touch' || !scroll) return
            const touch = event.touches[0]
            const dx = touch.clientX - drag.startX
            const dy = touch.clientY - drag.startY
            if (!drag.active) {
                // Scrolling the list (up) or swiping sideways: let the browser have the gesture.
                if (dy < 0 || scroll.scrollTop > 0 || (Math.abs(dx) > DRAG_SLOP && Math.abs(dx) > dy)) {
                    drag = null
                    return
                }
                if (dy === 0) return
            }
            // Stop the list's own overscroll from the first downward move, or iOS takes the gesture.
            if (event.cancelable) event.preventDefault()
            move(touch.clientY, event.timeStamp)
        }

        function onTouchEnd(event: TouchEvent) {
            if (drag?.source === 'touch') release(event.type === 'touchcancel', event.timeStamp)
        }

        sheetElement.addEventListener('pointerdown', onPointerDown)
        sheetElement.addEventListener('pointermove', onPointerMove)
        sheetElement.addEventListener('pointerup', onPointerEnd)
        sheetElement.addEventListener('pointercancel', onPointerEnd)
        scroll?.addEventListener('touchstart', onTouchStart, { passive: true })
        scroll?.addEventListener('touchmove', onTouchMove, { passive: false })
        scroll?.addEventListener('touchend', onTouchEnd)
        scroll?.addEventListener('touchcancel', onTouchEnd)

        return () => {
            cancelAnimation?.()
            sheetElement.style.transform = ''
            sheetElement.style.willChange = ''
            sheetElement.removeEventListener('pointerdown', onPointerDown)
            sheetElement.removeEventListener('pointermove', onPointerMove)
            sheetElement.removeEventListener('pointerup', onPointerEnd)
            sheetElement.removeEventListener('pointercancel', onPointerEnd)
            scroll?.removeEventListener('touchstart', onTouchStart)
            scroll?.removeEventListener('touchmove', onTouchMove)
            scroll?.removeEventListener('touchend', onTouchEnd)
            scroll?.removeEventListener('touchcancel', onTouchEnd)
        }
    }, [sheet, scroll, handleSelector])
}
