// Bound both the wait for coordination and the request inside the lock. A transport
// that ignores cancellation must not keep the lock or publish a late result.
export async function withSessionTimeout<T>(
    run: (signal: AbortSignal, cancelled: Promise<never>) => Promise<T>,
    parent?: AbortSignal,
): Promise<T> {
    parent?.throwIfAborted()
    const controller = new AbortController()
    const abort = () => controller.abort()
    const cancelled = new Promise<never>((_, reject) => {
        controller.signal.addEventListener('abort', () => reject(controller.signal.reason), { once: true })
    })
    parent?.addEventListener('abort', abort, { once: true })
    const timer = window.setTimeout(abort, 15_000)
    try {
        return await Promise.race([run(controller.signal, cancelled), cancelled])
    } finally {
        window.clearTimeout(timer)
        parent?.removeEventListener('abort', abort)
    }
}
