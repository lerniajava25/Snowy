import { act, createEvent, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useDragToClose } from './useDragToClose'

// jsdom has no layout: the sheet is 400 px high, so it closes when dragged more than 120 px (30 %).
const HEIGHT = 400

const onClose = vi.fn()
const onExpand = vi.fn()

type SheetProps = { onClose?: () => void; onExpand?: () => void; closeKey?: string }

function Sheet(props: SheetProps) {
    const [sheet, setSheet] = useState<HTMLElement | null>(null)
    const [scroll, setScroll] = useState<HTMLElement | null>(null)
    useDragToClose({ sheet, scroll, handleSelector: '.handle', ...props })
    return (
        <section ref={setSheet} data-testid="sheet">
            <div className="handle">
                Dra här
                <button type="button">Stäng</button>
            </div>
            <div ref={setScroll}>
                <p>En rad</p>
            </div>
        </section>
    )
}

const sheet = () => screen.getByTestId('sheet')

// The time of each event decides the speed, so it is set instead of waiting.
function dispatch(type: 'pointerDown' | 'pointerMove' | 'pointerUp' | 'pointerCancel', target: Element, y: number, time: number) {
    const event = createEvent[type](target, { bubbles: true })
    for (const [key, value] of Object.entries({ clientX: 0, clientY: y, pointerId: 1, isPrimary: true, pointerType: 'touch', button: 0, timeStamp: time })) {
        Object.defineProperty(event, key, { value })
    }
    fireEvent(target, event)
}

// Drags from y = 0. Slow unless told otherwise: the pointer is held still before it is lifted.
function drag(to: number, { from = screen.getByText('Dra här'), fast = false, cancel = false } = {}) {
    dispatch('pointerDown', from, 0, 1000)
    dispatch('pointerMove', sheet(), to / 2, 1020)
    dispatch('pointerMove', sheet(), to, 1040)
    dispatch(cancel ? 'pointerCancel' : 'pointerUp', sheet(), to, fast ? 1041 : 2000)
}

// Ends the running animation, as the browser does.
function finishAnimation() {
    const event = new Event('transitionend')
    Object.defineProperty(event, 'propertyName', { value: 'transform' })
    act(() => void sheet().dispatchEvent(event))
}

function touch(type: 'touchStart' | 'touchMove' | 'touchEnd', y: number, time: number, x = 0) {
    const event = createEvent[type](screen.getByText('En rad'), { touches: [{ clientX: x, clientY: y }] as unknown as Touch[] })
    Object.defineProperty(event, 'timeStamp', { value: time })
    fireEvent(screen.getByText('En rad'), event)
    return event
}

beforeEach(() => {
    vi.resetAllMocks()
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(HEIGHT)
    // jsdom cannot capture pointers.
    HTMLElement.prototype.setPointerCapture = vi.fn()
})

describe('useDragToClose', () => {
    it('follows the finger, and closes after a long drag when the sheet has slid out', () => {
        render(<Sheet onClose={onClose} />)
        dispatch('pointerDown', screen.getByText('Dra här'), 0, 1000)
        dispatch('pointerMove', sheet(), 150, 1500)
        expect(sheet().style.transform).toBe('translateY(150px)')
        dispatch('pointerUp', sheet(), 150, 2000)
        expect(onClose).not.toHaveBeenCalled()

        finishAnimation()
        expect(onClose).toHaveBeenCalledOnce()
    })

    it('closes after a short but quick flick', () => {
        render(<Sheet onClose={onClose} />)
        drag(60, { fast: true })
        finishAnimation()
        expect(onClose).toHaveBeenCalledOnce()
    })

    it('opens a collapsed sheet that is dragged up', () => {
        render(<Sheet onExpand={onExpand} />)
        drag(-60)
        expect(onExpand).toHaveBeenCalledOnce()
    })

    it('can be pulled down in the list when that is at the top', () => {
        render(<Sheet onClose={onClose} />)
        touch('touchStart', 0, 1000)
        expect(touch('touchMove', 75, 1500).defaultPrevented).toBe(true)
        touch('touchMove', 150, 1600)
        touch('touchEnd', 150, 2500)
        finishAnimation()
        expect(onClose).toHaveBeenCalledOnce()
    })
})

describe('useDragToClose leaves the sheet open', () => {
    it.each([
        { name: 'after a short, slow drag', to: 60, options: {} },
        { name: 'when it is dragged up', to: -200, options: {} },
        { name: 'when the browser takes over the gesture', to: 200, options: { cancel: true } },
    ])('$name', ({ to, options }) => {
        render(<Sheet onClose={onClose} />)
        drag(to, options)
        finishAnimation()
        expect(onClose).not.toHaveBeenCalled()
        expect(sheet().style.transform).toBe('')
    })

    it('when a button in the header is pressed', () => {
        render(<Sheet onClose={onClose} />)
        drag(200, { from: screen.getByRole('button', { name: 'Stäng' }) })
        finishAnimation()
        expect(onClose).not.toHaveBeenCalled()
    })

    it('when it shows something else before the drag has ended', () => {
        const { rerender } = render(<Sheet onClose={onClose} closeKey="A" />)
        dispatch('pointerDown', screen.getByText('Dra här'), 0, 1000)
        dispatch('pointerMove', sheet(), 200, 1500)
        rerender(<Sheet onClose={onClose} closeKey="B" />)
        dispatch('pointerUp', sheet(), 200, 2000)
        finishAnimation()
        expect(onClose).not.toHaveBeenCalled()
    })

    it('when the list is scrolled or swiped sideways', () => {
        render(<Sheet onClose={onClose} />)
        touch('touchStart', 0, 1000)
        expect(touch('touchMove', -30, 1100).defaultPrevented).toBe(false)
        touch('touchMove', 200, 1200)
        touch('touchEnd', 200, 2500)

        touch('touchStart', 0, 3000)
        expect(touch('touchMove', 5, 3100, 60).defaultPrevented).toBe(false)
        touch('touchEnd', 5, 4000)
        finishAnimation()
        expect(onClose).not.toHaveBeenCalled()
    })

    it('when it cannot be closed; it only gives a little', () => {
        render(<Sheet onExpand={onExpand} />)
        dispatch('pointerDown', screen.getByText('Dra här'), 0, 1000)
        dispatch('pointerMove', sheet(), 300, 1500)
        expect(sheet().style.transform).toBe('translateY(16px)')
        dispatch('pointerUp', sheet(), 300, 2000)
        finishAnimation()
        expect(onExpand).not.toHaveBeenCalled()
        expect(sheet().style.transform).toBe('')
    })
})
