// At most this many photos load at the same time; the rest wait their turn.
const MAX_CONCURRENT = 3

let activeLoads = 0
const waiting: (() => void)[] = []

// Waits for a free loading slot. Resolves with a release function (safe to call more than once);
// rejects and leaves the queue if the signal aborts first.
export function acquireSlot(signal: AbortSignal): Promise<() => void> {
    return new Promise((resolve, reject) => {
        const grant = () => {
            activeLoads++
            let released = false
            resolve(() => {
                if (released) return
                released = true
                activeLoads--
                waiting.shift()?.()
            })
        }
        if (activeLoads < MAX_CONCURRENT) {
            grant()
            return
        }
        const onAbort = () => {
            const index = waiting.indexOf(start)
            if (index !== -1) waiting.splice(index, 1)
            reject(signal.reason)
        }
        const start = () => {
            signal.removeEventListener('abort', onAbort)
            grant()
        }
        waiting.push(start)
        signal.addEventListener('abort', onAbort, { once: true })
    })
}
