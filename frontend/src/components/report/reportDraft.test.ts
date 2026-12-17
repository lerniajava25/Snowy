import { describe, expect, it } from 'vitest'
import type { ReportResponse } from '../../types/api'
import { draftChanges, rebaseDraft, toDraft } from './reportDraft'

function report(overrides: Partial<ReportResponse> = {}): ReportResponse {
    return {
        id: 1,
        organizationId: 1,
        userId: 7,
        latitude: 65.3172,
        longitude: 21.4794,
        snowDepthCm: 12,
        description: 'Plogat i morse.',
        surfaceType: 'PACKED_SNOW',
        confirmedAt: '2026-12-15T08:00:00Z',
        aiStatus: 'COMPLETED',
        aiSurfaceType: 'PACKED_SNOW',
        aiAnalysis: null,
        aiModel: null,
        aiAnalyzedAt: '2026-12-15T08:00:00Z',
        editedAt: null,
        createdAt: '2026-12-15T08:00:00Z',
        updatedAt: '2026-12-15T08:00:00Z',
        version: 3,
        ...overrides,
    }
}

describe('toDraft', () => {
    it('shows an older decimal depth with a comma, never rounded', () => {
        expect(toDraft(report({ snowDepthCm: 12.5 })).depthText).toBe('12,5')
        expect(toDraft(report({ snowDepthCm: 0.25 })).depthText).toBe('0,25')
    })

    it('copies the position, surface and comment', () => {
        expect(toDraft(report())).toEqual({
            position: { latitude: 65.3172, longitude: 21.4794 },
            depthText: '12',
            surface: 'PACKED_SNOW',
            other: '',
            comment: 'Plogat i morse.',
        })
    })
})

describe('draftChanges', () => {
    it('finds nothing when nothing changed', () => {
        expect(draftChanges(toDraft(report()), report())).toEqual({ patch: {}, surface: null, changed: false })
    })

    it('sends only the surface when only the surface changed', () => {
        const draft = { ...toDraft(report()), surface: 'ICE' as const }
        expect(draftChanges(draft, report())).toEqual({ patch: {}, surface: 'ICE', changed: true })
    })

    it('patches only the depth when only the depth changed', () => {
        const draft = { ...toDraft(report()), depthText: '20' }
        expect(draftChanges(draft, report())).toEqual({ patch: { snowDepthCm: 20 }, surface: null, changed: true })
    })

    it('does not count an untouched decimal depth as a change', () => {
        const saved = report({ snowDepthCm: 12.5 })
        expect(draftChanges(toDraft(saved), saved).changed).toBe(false)
    })

    it('counts an invalid depth as changed but never puts it in the patch', () => {
        const draft = { ...toDraft(report()), depthText: 'mycket' }
        expect(draftChanges(draft, report())).toEqual({ patch: {}, surface: null, changed: true })
    })
})

describe('rebaseDraft', () => {
    it('takes the new values for fields the user has not touched', () => {
        const base = toDraft(report())
        const latest = report({ snowDepthCm: 30, surfaceType: 'ICE', description: 'Ny kommentar.', version: 4 })

        const { draft, base: nextBase } = rebaseDraft(base, base, latest)

        expect(draft).toEqual(toDraft(latest))
        expect(nextBase).toEqual(toDraft(latest))
    })

    it("keeps the user's own changes", () => {
        const base = toDraft(report())
        const edited = { ...base, depthText: '25', comment: 'Min text.' }
        const latest = report({ snowDepthCm: 30, surfaceType: 'ICE', version: 4 })

        const { draft } = rebaseDraft(edited, base, latest)

        expect(draft.depthText).toBe('25')
        expect(draft.comment).toBe('Min text.')
        // Not touched by the user: the new surface comes through.
        expect(draft.surface).toBe('ICE')
    })

    it('treats "05" and "5" as the same untouched depth', () => {
        const base = { ...toDraft(report({ snowDepthCm: 5 })), depthText: '5' }
        const edited = { ...base, depthText: '05' }

        const { draft } = rebaseDraft(edited, base, report({ snowDepthCm: 8 }))

        expect(draft.depthText).toBe('8')
    })
})
