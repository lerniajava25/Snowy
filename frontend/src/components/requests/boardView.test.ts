import { describe, expect, it } from 'vitest'
import { emptyTextsFor, hintFor, SCOPES, STATUSES, viewFrom } from './boardView'

const view = (query: string, hasOwnTask = false) => viewFrom(new URLSearchParams(query), hasOwnTask)

describe('viewFrom', () => {
    it('starts with what is waiting, or with the request the user is in the middle of', () => {
        expect(view('')).toEqual({ scope: 'alla', status: 'vantar' })
        expect(view('', true)).toEqual({ scope: 'mina', status: 'pagar' })
    })

    it('keeps what is in the address, also when the user has a request of their own', () => {
        expect(view('status=klara&visa=alla', true)).toEqual({ scope: 'alla', status: 'klara' })
        expect(view('status=vantar', true)).toEqual({ scope: 'alla', status: 'vantar' })
        expect(view('visa=mina')).toEqual({ scope: 'mina', status: 'vantar' })
    })

    it("shows the user's own measurements under Klara unless another choice is made", () => {
        expect(view('status=klara')).toEqual({ scope: 'mina', status: 'klara' })
    })

    it('ignores values that do not exist', () => {
        expect(view('status=borta&visa=ingen')).toEqual({ scope: 'alla', status: 'vantar' })
    })
})

describe('texts', () => {
    it('explains every empty list, for every role', () => {
        for (const isCoordinator of [true, false]) {
            for (const status of STATUSES) {
                for (const { id: scope } of SCOPES) {
                    const { title, text } = emptyTextsFor({ scope, status }, isCoordinator)
                    expect(title).not.toBe('')
                    expect(text).not.toBe('')
                }
            }
        }
    })

    it('tells only those who can create a request to do so', () => {
        const waiting = { scope: 'alla', status: 'vantar' } as const
        expect(emptyTextsFor(waiting, true).text).toContain('Ny förfrågan')
        expect(emptyTextsFor(waiting, false).text).not.toContain('Ny förfrågan')
    })

    it("does not promise a USER everyone's measurements", () => {
        const done = { scope: 'alla', status: 'klara' } as const
        expect(hintFor(done, true)).toMatch(/^Alla skickade mätningar/)
        expect(hintFor(done, false)).toMatch(/^Dina skickade mätningar/)
    })
})
