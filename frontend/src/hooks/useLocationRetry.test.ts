import { act, renderHook } from '@testing-library/react'
import { useState } from 'react'
import { describe, expect, it } from 'vitest'
import type { useGeolocation } from './useGeolocation'
import { useLocationRetry } from './useLocationRetry'

type Location = ReturnType<typeof useGeolocation>

const HERE = { latitude: 65.3172, longitude: 21.4794 }

function at(status: Location['status'], position: Location['position'] = null): Location {
    return { status, position, accuracy: position && 5, stale: false, retry: undefined }
}

// A retry starts at once, like in useGeolocation. answer is what the device says next.
function renderRetry(start: Location) {
    const { result } = renderHook(() => {
        const [location, answer] = useState(start)
        const retry = () => answer((current) => ({ ...current, status: 'loading' }))
        return { ...useLocationRetry({ ...location, retry }), answer }
    })
    return {
        result,
        answer: (location: Location) => act(() => result.current.answer(location)),
        retry: () => act(() => result.current.startRetry()),
    }
}

describe('useLocationRetry', () => {
    it('waits for the first position, and then has nothing to say', () => {
        const { result, answer } = renderRetry(at('loading'))
        expect(result.current).toMatchObject({ loadingPosition: true, locationIssue: null })
        answer(at('ok', HERE))
        expect(result.current).toMatchObject({ loadingPosition: false, locationIssue: null, positionNotUpdated: false })
    })

    it.each(['denied', 'unavailable'] as const)('keeps the message while a retry runs, and drops it when it works (%s)', (issue) => {
        const { result, answer, retry } = renderRetry(at(issue))
        expect(result.current.locationIssue).toBe(issue)

        retry()
        expect(result.current).toMatchObject({ locationIssue: issue, loadingPosition: false, retryFrom: issue })

        answer(at('ok', HERE))
        expect(result.current).toMatchObject({ locationIssue: null, retryFrom: null })
    })

    it('shows the new reason when a retry fails in another way', () => {
        const { result, answer, retry } = renderRetry(at('unavailable'))
        retry()
        answer(at('denied'))
        expect(result.current).toMatchObject({ locationIssue: 'denied', retryFrom: null })
    })

    it('says that a known position was not updated, until a retry works', () => {
        const { result, answer, retry } = renderRetry(at('unavailable', HERE))
        expect(result.current).toMatchObject({ positionNotUpdated: true, locationIssue: null })

        retry()
        expect(result.current.positionNotUpdated).toBe(true)
        answer(at('ok', HERE))
        expect(result.current.positionNotUpdated).toBe(false)
    })
})
