import { describe, expect, it } from 'vitest'
import type { CurrentUserResponse, MeasurementRequestResponse, Role } from '../../types/api'
import { canAccept, canCancel, canPerform, claimState, isMine, requestTitle } from './requestInfo'

type Me = Pick<CurrentUserResponse, 'id' | 'role'>

const USER: Me = { id: 7, role: 'USER' }
const OTHER_USER: Me = { id: 8, role: 'USER' }
const AGENT: Me = { id: 12, role: 'AGENT' }
const OTHER_AGENT: Me = { id: 13, role: 'AGENT' }
const ADMIN: Me = { id: 1, role: 'ADMIN' }

function request(overrides: Partial<MeasurementRequestResponse>): MeasurementRequestResponse {
    return {
        id: 100,
        organizationId: 1,
        requestedBy: AGENT.id,
        assignedTo: null,
        assignmentType: 'BROADCAST',
        sourceReportId: null,
        resultReportId: null,
        latitude: 65.3172,
        longitude: 21.4794,
        message: 'Mät snödjupet vid busshållplatsen.',
        status: 'PENDING',
        createdAt: '2026-12-15T08:00:00Z',
        updatedAt: '2026-12-15T08:00:00Z',
        completedAt: null,
        ...overrides,
    }
}

const broadcast = request({})
const forUser = request({ assignmentType: 'INDIVIDUAL', assignedTo: USER.id })
const forOtherUser = request({ assignmentType: 'INDIVIDUAL', assignedTo: OTHER_USER.id })
const takenByUser = request({ status: 'IN_PROGRESS', assignedTo: USER.id })
const takenByOther = request({ status: 'IN_PROGRESS', assignedTo: OTHER_USER.id })
const completed = request({ status: 'COMPLETED', assignedTo: USER.id, resultReportId: 5 })
const cancelled = request({ status: 'CANCELLED' })

describe('canAccept', () => {
    it('lets anyone take a waiting broadcast', () => {
        for (const me of [USER, AGENT, ADMIN]) expect(canAccept(broadcast, me)).toBe(true)
    })

    it('lets only the chosen person take a request meant for them', () => {
        expect(canAccept(forUser, USER)).toBe(true)
        expect(canAccept(forOtherUser, USER)).toBe(false)
        expect(canAccept(forUser, ADMIN)).toBe(false)
    })

    it('never offers a request that is no longer waiting, or to a signed-out user', () => {
        for (const taken of [takenByUser, takenByOther, completed, cancelled]) expect(canAccept(taken, USER)).toBe(false)
        expect(canAccept(broadcast, null)).toBe(false)
    })
})

describe('canPerform', () => {
    it('is only for the person who has taken the request', () => {
        expect(canPerform(takenByUser, USER)).toBe(true)
        expect(canPerform(takenByOther, USER)).toBe(false)
        expect(canPerform(takenByUser, ADMIN)).toBe(false)
    })

    it('needs the request to be in progress', () => {
        for (const other of [broadcast, forUser, completed, cancelled]) expect(canPerform(other, USER)).toBe(false)
        expect(canPerform(takenByUser, null)).toBe(false)
    })
})

describe('canCancel', () => {
    it('lets the AGENT who created an open request cancel it, but not another AGENT', () => {
        expect(canCancel(broadcast, AGENT)).toBe(true)
        expect(canCancel(takenByOther, AGENT)).toBe(true)
        expect(canCancel(broadcast, OTHER_AGENT)).toBe(false)
    })

    it('lets an ADMIN cancel any open request', () => {
        expect(canCancel(broadcast, ADMIN)).toBe(true)
        expect(canCancel(takenByUser, ADMIN)).toBe(true)
    })

    // An AGENT who has become a USER keeps the right to cancel what they created, as in the backend.
    it('lets a USER cancel an open request they created, but not one they only took', () => {
        expect(canCancel(request({ requestedBy: USER.id }), USER)).toBe(true)
        expect(canCancel(request({ requestedBy: USER.id, status: 'IN_PROGRESS', assignedTo: OTHER_USER.id }), USER)).toBe(true)
        expect(canCancel(takenByUser, USER)).toBe(false)
    })

    it('cannot cancel what is already completed or cancelled', () => {
        for (const me of [AGENT, ADMIN]) {
            expect(canCancel(completed, me)).toBe(false)
            expect(canCancel(cancelled, me)).toBe(false)
        }
        expect(canCancel(broadcast, null)).toBe(false)
    })
})

describe('isMine', () => {
    it('is what the user has taken or is meant to take', () => {
        expect(isMine(takenByUser, USER)).toBe(true)
        expect(isMine(forUser, USER)).toBe(true)
        expect(isMine(takenByOther, USER)).toBe(false)
        expect(isMine(broadcast, USER)).toBe(false)
    })

    it('also covers what an AGENT or ADMIN created, but not what a USER created', () => {
        expect(isMine(broadcast, AGENT)).toBe(true)
        expect(isMine(request({ requestedBy: ADMIN.id }), ADMIN)).toBe(true)
        expect(isMine(broadcast, OTHER_AGENT)).toBe(false)
        expect(isMine(request({ requestedBy: USER.id }), USER)).toBe(false)
        expect(isMine(broadcast, null)).toBe(false)
    })
})

describe('claimState', () => {
    it('is mine or other once the request is in progress', () => {
        expect(claimState(takenByUser, USER.id)).toBe('mine')
        expect(claimState(takenByOther, USER.id)).toBe('other')
        expect(claimState(takenByUser, null)).toBe('other')
    })

    it('is pending while nobody has taken it, even when it is meant for me', () => {
        expect(claimState(broadcast, USER.id)).toBe('pending')
        expect(claimState(forUser, USER.id)).toBe('pending')
    })

    it('is the same for every role', () => {
        const roles: Role[] = ['USER', 'AGENT', 'ADMIN']
        for (const role of roles) {
            expect(claimState(request({ status: 'IN_PROGRESS', assignedTo: 50 }), role === 'USER' ? 50 : 51)).toBe(
                role === 'USER' ? 'mine' : 'other',
            )
        }
    })
})

describe('requestTitle', () => {
    it('keeps a message of up to 20 characters as it is', () => {
        expect(requestTitle('Kort')).toBe('Kort')
        expect(requestTitle('Exakt tjugo tecken!!')).toBe('Exakt tjugo tecken!!')
    })

    it('cuts a longer message after a whole word, at most 20 characters with the ellipsis', () => {
        const title = requestTitle('Mät snödjupet på bron mot E4:an')
        expect(title).toBe('Mät snödjupet på…')
        expect([...title].length).toBeLessThanOrEqual(20)
    })

    it('cuts inside a word when a whole word would leave too little', () => {
        expect(requestTitle('Snödjupsmätningbehövs nu')).toBe('Snödjupsmätningbehö…')
    })

    it('joins lines and extra spaces', () => {
        expect(requestTitle('  rad ett\nrad två  ')).toBe('rad ett rad två')
    })

    it('counts an emoji as one character', () => {
        const title = requestTitle('😀'.repeat(25))
        expect([...title].length).toBe(20)
        expect(title.endsWith('…')).toBe(true)
    })
})
