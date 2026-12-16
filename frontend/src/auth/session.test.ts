import { describe, expect, it, vi } from 'vitest'
import type { CurrentUserResponse } from '../types/api'
import {
    clearAccessToken,
    getAccessToken,
    getCurrentUser,
    getSignOutNotice,
    setAccessToken,
    setCurrentUser,
    setSignOutNotice,
    subscribeToSession,
} from './session'

const me: CurrentUserResponse = {
    id: 7,
    email: 'test@example.com',
    firstName: 'Test',
    lastName: 'Testsson',
    role: 'USER',
    organization: { id: 1, name: 'Piteå kommun' },
}

function signIn() {
    setAccessToken('test-token')
    setCurrentUser(me)
}

describe('clearAccessToken', () => {
    it('removes the token and the user, and tells the listeners once both are gone', () => {
        signIn()
        const seen: unknown[] = []
        const unsubscribe = subscribeToSession(() => seen.push([getAccessToken(), getCurrentUser()]))

        clearAccessToken()
        unsubscribe()

        expect(getAccessToken()).toBeNull()
        expect(getCurrentUser()).toBeNull()
        expect(seen).toEqual([[null, null]])
    })

    it('keeps the reason it is given, and has none after a normal logout', () => {
        signIn()
        clearAccessToken('session-expired')
        expect(getSignOutNotice()).toBe('session-expired')

        signIn()
        clearAccessToken()
        expect(getSignOutNotice()).toBeNull()
    })
})

describe('setSignOutNotice', () => {
    it('is ignored while someone is signed in', () => {
        signIn()
        const listener = vi.fn()
        const unsubscribe = subscribeToSession(listener)

        setSignOutNotice('report-not-sent')
        unsubscribe()

        expect(getSignOutNotice()).toBeNull()
        expect(listener).not.toHaveBeenCalled()
    })

    it('gives a more specific reason once the session has ended', () => {
        signIn()
        clearAccessToken('session-expired')

        setSignOutNotice('report-not-sent')

        expect(getSignOutNotice()).toBe('report-not-sent')
    })

    it('is gone after the next login', () => {
        setSignOutNotice('report-not-sent')

        setAccessToken('new-token')

        expect(getSignOutNotice()).toBeNull()
    })
})

describe('subscribeToSession', () => {
    it('stops telling a listener that has unsubscribed', () => {
        const listener = vi.fn()
        const unsubscribe = subscribeToSession(listener)
        setAccessToken('test-token')
        expect(listener).toHaveBeenCalledTimes(1)

        unsubscribe()
        clearAccessToken()

        expect(listener).toHaveBeenCalledTimes(1)
    })
})
