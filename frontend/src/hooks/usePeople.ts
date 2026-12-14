import { useEffect, useState } from 'react'
import { listAllEligibleAssignees } from '../services/measurementRequests'
import type { RecipientResponse } from '../types/api'

// Names for AGENT and ADMIN. null while loading; empty when they cannot be fetched, which must not stop the page.
// TODO: the names should come with the request from the backend. Eligible assignees only covers active people,
// and a USER may not read it at all.
export function usePeople(enabled: boolean): RecipientResponse[] | null {
    const [people, setPeople] = useState<RecipientResponse[] | null>(null)

    useEffect(() => {
        if (!enabled) return
        const controller = new AbortController()
        listAllEligibleAssignees(controller.signal)
            .then((loaded) => {
                if (!controller.signal.aborted) setPeople(loaded)
            })
            .catch(() => {
                if (!controller.signal.aborted) setPeople([])
            })
        return () => controller.abort()
    }, [enabled])

    return people
}
