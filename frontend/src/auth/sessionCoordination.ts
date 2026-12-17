// Only non-secret state markers are shared. Never store or broadcast credentials.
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

export function isSessionId(value: unknown): value is string {
    return typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
}

export function activeMarker(id: string) {
    return 'active:' + id
}

export function activeSessionId(value: string) {
    const id = value.slice('active:'.length)
    return value.startsWith('active:') && isSessionId(id) ? id : null
}

export function pendingLogoutId(value: string) {
    return value.startsWith('logout:') ? activeSessionId(value.slice('logout:'.length)) : null
}

// Nonces distinguish pending or completed operations. They cannot restore a session.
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

type BusyClaim = { readonly owner: string; phase: 'ready' | 'sending' | 'finished' }
type Guard = <T>(request: (signal?: AbortSignal) => Promise<T>) => Promise<T>
const direct: Guard = request => request()

let releaseError: CoordinationError | null = null
type LockNotice = 'busy' | 'release' | 'blocked' | 'unsafe' | 'missing' | 'unavailable' | 'recovered'
let lockNotice: LockNotice | null = null
const lockListeners = new Set<() => void>()

export function subscribeToLockNotice(listener: () => void) {
    lockListeners.add(listener)
    return () => { lockListeners.delete(listener) }
}

export function getLockNotice() {
    return lockNotice
}

function reportLock(notice: LockNotice | null) {
    lockNotice = notice
    lockListeners.forEach(listener => listener())
}

export function getLockReleaseError() {
    return releaseError
}

function openMutex(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
        // Open the current version, including after an explicit recovery.
        let open: IDBOpenDBRequest
        try {
            open = indexedDB.open(key)
        } catch {
            reportLock('unavailable')
            reject(new CoordinationError())
            return
        }
        let blocked = false
        open.onblocked = () => {
            blocked = true
            reportLock('blocked')
            reject(new CoordinationError())
        }
        open.onupgradeneeded = () => open.result.createObjectStore('mutex')
        open.onerror = () => {
            if (!blocked) reportLock('unavailable')
            reject(new CoordinationError())
        }
        open.onsuccess = () => {
            if (blocked) return open.result.close()
            resolve(open.result)
        }
    })
}

// Resolve only at commit. A request success alone cannot establish ownership.
function transaction<T>(db: IDBDatabase, mode: IDBTransactionMode,
    work: (store: IDBObjectStore, done: (value: T) => void) => void): Promise<T> {
    return new Promise((resolve, reject) => {
        const tx = db.transaction('mutex', mode, { durability: 'strict' })
        let result: T
        tx.onabort = () => reject(tx.error ?? new DOMException('', 'AbortError'))
        tx.oncomplete = () => resolve(result)
        work(tx.objectStore('mutex'), value => { result = value })
    })
}

function updateClaim(db: IDBDatabase, claim: BusyClaim, action: 'acquire' | 'release' | 'sending' | 'finished') {
    return transaction<boolean>(db, 'readwrite', (store, done) => {
        if (action === 'acquire') {
            store.add(claim, 'busy')
            done(true)
            return
        }
        const read = store.get('busy')
        read.onsuccess = () => {
            const current: BusyClaim | undefined = read.result
            if (current?.owner !== claim.owner || current.phase !== claim.phase) {
                done(action === 'release' && current === undefined)
                return
            }
            if (action === 'release') store.delete('busy')
            else store.put({ owner: claim.owner, phase: action }, 'busy')
            done(true)
        }
    })
}

async function releaseClaim(db: IDBDatabase, claim: BusyClaim) {
    for (let attempt = 0; attempt < 2; attempt++) {
        try {
            if (await updateClaim(db, claim, 'release')) {
                releaseError = null
                return
            }
            break
        } catch (error) {
            const transient = error instanceof DOMException && ['AbortError', 'UnknownError'].includes(error.name)
            if (attempt || !transient) break
            await new Promise(resolve => setTimeout(resolve, 100))
        }
    }
    releaseError = new CoordinationError()
    reportLock('release')
    console.error('Det gick inte att bekräfta att inloggningslåset frigjordes.')
}

// Explicit only. A closed connection cannot prove that a late HTTP response
// will not set a cookie. Never recover an in-flight or pre-protocol claim.
export async function recoverAbandonedClaim(): Promise<void> {
    try {
        await recoverLockedClaim()
    } catch (error) {
        if (!(error instanceof CoordinationError)) reportLock('unavailable')
        throw new CoordinationError()
    }
}

async function recoverLockedClaim() {
    if (navigator.locks || typeof indexedDB === 'undefined' || import.meta.env.VITE_USE_MOCK_API === 'true') {
        reportLock('unavailable')
        throw new CoordinationError()
    }
    const db = await openMutex()
    const version = db.version
    let snapshot: BusyClaim | undefined
    try {
        snapshot = await transaction<BusyClaim | undefined>(db, 'readonly', (store, done) => {
            const read = store.get('busy')
            read.onsuccess = () => done(read.result)
        })
    } finally {
        db.close()
    }
    if (snapshot === undefined) {
        releaseError = null
        reportLock('missing')
        throw new CoordinationError()
    }
    if (!snapshot) {
        reportLock('unsafe')
        throw new CoordinationError()
    }
    const { owner, phase } = snapshot
    if (typeof owner !== 'string' || !owner || (phase !== 'ready' && phase !== 'finished')) {
        reportLock('unsafe')
        throw new CoordinationError()
    }

    await new Promise<void>((resolve, reject) => {
        const open = indexedDB.open(key, version + 1)
        let cancelled = false
        let removed = false
        open.onblocked = () => {
            // IDB open requests cannot be cancelled. Abort any eventual upgrade.
            cancelled = true
            reportLock('blocked')
            reject(new CoordinationError())
        }
        open.onerror = () => {
            if (!cancelled) reportLock('unsafe')
            reject(new CoordinationError())
        }
        open.onupgradeneeded = event => {
            const tx = open.transaction!
            if (cancelled || event.oldVersion !== version) return tx.abort()
            const store = tx.objectStore('mutex')
            const read = store.get('busy')
            read.onsuccess = () => {
                const current: BusyClaim | undefined = read.result
                if (current?.owner !== owner || current.phase !== phase) return tx.abort()
                store.delete('busy')
                removed = true
            }
        }
        open.onsuccess = () => {
            open.result.close()
            if (!removed || cancelled) {
                if (!cancelled) reportLock('unsafe')
                return reject(new CoordinationError())
            }
            releaseError = null
            reportLock('recovered')
            resolve()
        }
    })
}

export async function exclusive<T>(operation: (guard: Guard) => Promise<T>): Promise<T> {
    if (import.meta.env.VITE_USE_MOCK_API === 'true') {
        const result = mockQueue.then(() => operation(direct))
        mockQueue = result.catch(() => undefined)
        return result
    }
    if (navigator.locks) return navigator.locks.request(key, { mode: 'exclusive' }, () => operation(direct))
    if (typeof indexedDB === 'undefined') {
        reportLock('unavailable')
        throw new CoordinationError()
    }
    const claim: BusyClaim = { owner: newGeneration(), phase: 'ready' }
    const db = await openMutex()
    let lost = false
    let interrupt: (() => void) | undefined
    // Do not close on versionchange: recovery must wait for the owner.
    db.onclose = () => {
        lost = true
        reportLock('unsafe')
        interrupt?.()
    }
    async function transition(phase: 'sending' | 'finished') {
        if (lost) throw new CoordinationError()
        const owned = await updateClaim(db, claim, phase)
        if (!owned || lost) throw new CoordinationError()
        claim.phase = phase
    }
    const guard: Guard = async request => {
        await transition('sending')
        const controller = new AbortController()
        const disconnected = new Promise<never>((_, reject) => {
            interrupt = () => {
                reject(new CoordinationError())
                controller.abort()
            }
        })
        try {
            return await Promise.race([request(controller.signal), disconnected])
        } finally {
            interrupt = undefined
            // Check even rejected responses before accepting a 401 as a recovery decision.
            await transition('finished')
        }
    }
    let acquired = false
    try {
        try {
            acquired = await updateClaim(db, claim, 'acquire')
        } catch (error) {
            reportLock(error instanceof DOMException && error.name === 'ConstraintError' ? 'busy' : 'unavailable')
            throw new CoordinationError()
        }
        if (!acquired || lost) throw new CoordinationError()
        reportLock(null)
        return await operation(guard)
    } finally {
        if (acquired && (lost || claim.phase === 'sending')) reportLock('unsafe')
        if (acquired && !lost && claim.phase !== 'sending') await releaseClaim(db, claim)
        db.close()
    }
}
