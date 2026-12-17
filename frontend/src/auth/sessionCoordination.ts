// Only anonymous generation markers are shared. Never store or broadcast credentials.
const key = 'snowy.session.v1'
let channel: BroadcastChannel | undefined
// Mock clients have independent in-memory cookie jars. Never alter the real browser generation.
let mockMarker = ''
let mockQueue: Promise<unknown> = Promise.resolve()

export class CoordinationError extends Error {
    constructor() {
        super('Det går inte att samordna inloggningen. Stäng andra Snowy-flikar och kontrollera att webbplatsdata tillåts.')
    }
}

// Also available on HTTP origins without Web Locks.
export function newGeneration() {
    return crypto.getRandomValues(new Uint32Array(4)).join('-')
}

export function marker(): string {
    if (import.meta.env.VITE_USE_MOCK_API === 'true') return mockMarker
    try {
        return localStorage.getItem(key) ?? ''
    } catch {
        throw new CoordinationError()
    }
}

export function mark(value: string, announce = true) {
    if (import.meta.env.VITE_USE_MOCK_API === 'true') {
        mockMarker = value
        return
    }
    try {
        localStorage.setItem(key, value)
    } catch {
        throw new CoordinationError()
    }
    if (announce) channel?.postMessage('changed')
}

export function listenForSessionChanges(sync: () => void) {
    if (typeof BroadcastChannel !== 'undefined') {
        channel = new BroadcastChannel(key)
        channel.onmessage = sync
    }
    const changed = (event: StorageEvent) => {
        if (event.key === key || event.key === null) sync()
    }
    window.addEventListener('storage', changed)
    return () => {
        channel?.close()
        channel = undefined
        window.removeEventListener('storage', changed)
    }
}

// Without Web Locks only explicit login/logout are allowed. A lost owner cannot be
// assumed dead based on elapsed time. Never hold an IDB transaction over fetch.
function busy(claim: boolean): Promise<void> {
    return new Promise((resolve, reject) => {
        const fail = () => reject(new CoordinationError())
        const open = indexedDB.open(key, 1)
        let blocked = false
        open.onblocked = () => {
            blocked = true
            fail()
        }
        open.onupgradeneeded = () => open.result.createObjectStore('mutex')
        open.onerror = fail
        open.onsuccess = () => {
            const db = open.result
            if (blocked) return db.close()
            const transaction = db.transaction('mutex', 'readwrite')
            const store = transaction.objectStore('mutex')
            if (claim) store.add(true, 'busy')
            else store.delete('busy')
            transaction.onabort = fail
            transaction.oncomplete = () => resolve()
            db.close()
        }
    })
}

export async function exclusive<T>(operation: () => Promise<T>): Promise<T> {
    if (import.meta.env.VITE_USE_MOCK_API === 'true') {
        const result = mockQueue.then(operation)
        mockQueue = result.catch(() => undefined)
        return result
    }
    if (navigator.locks) return navigator.locks.request(key, { mode: 'exclusive' }, operation)
    if (typeof indexedDB === 'undefined') throw new CoordinationError()
    await busy(true)
    try {
        return await operation()
    } finally {
        await busy(false)
    }
}
