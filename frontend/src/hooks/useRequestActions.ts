import { useRef, useState } from 'react'
import { getSessionId } from '../auth/session'
import { ApiError } from '../services/api'
import { getErrorMessage } from '../services/errorMessages'
import { acceptMeasurementRequest, cancelMeasurementRequest, getMeasurementRequest } from '../services/measurementRequests'
import type { Id, MeasurementRequestResponse } from '../types/api'
import { applyMeasurementRequest } from './useMeasurementRequests'

export type RequestAction = 'accept' | 'cancel'

const ACTIONS: Record<
    RequestAction,
    { send: typeof acceptMeasurementRequest; done: string; failed: string; unknown: string }
> = {
    accept: {
        send: acceptMeasurementRequest,
        done: 'Du har tagit uppdraget. Nu kan du utföra mätningen.',
        failed: 'Uppdraget kunde inte tas',
        unknown: 'Vi vet inte om du fick uppdraget',
    },
    cancel: {
        send: cancelMeasurementRequest,
        done: 'Förfrågan är avbruten.',
        failed: 'Förfrågan kunde inte avbrytas',
        unknown: 'Vi vet inte om förfrågan avbröts',
    },
}

type ActionError = { title: string; text: string; retry?: { action: RequestAction; id: Id } }

// done: the server confirmed the change. request: how it is now, null when the user may no longer see it,
// undefined when nobody knows.
type ActionResult = { done: boolean; request?: MeasurementRequestResponse | null }

// Taking and cancelling a request, with the same rules and messages on the board, the request's page and the map.
// Nothing changes on the screen until the server has confirmed it, and no action is repeated automatically.
export function useRequestActions(initialNotice: string | null = null) {
    const [running, setRunning] = useState<{ action: RequestAction; id: Id } | null>(null)
    const [notice, setNotice] = useState(initialNotice)
    const [error, setError] = useState<ActionError | null>(null)
    // State is not updated until the next render, so a quick double tap is stopped here.
    const runningRef = useRef(false)

    async function run(action: RequestAction, id: Id): Promise<ActionResult> {
        if (runningRef.current) return { done: false }
        runningRef.current = true
        setRunning({ action, id })
        clearMessages()
        // The session the action belongs to, so its result never reaches another one.
        const sessionId = getSessionId()
        try {
            const request = await ACTIONS[action].send(id)
            applyMeasurementRequest(id, request, sessionId)
            setNotice(ACTIONS[action].done)
            return { done: true, request }
        } catch (sendError) {
            return { done: false, request: await handleError(sendError, action, id, sessionId) }
        } finally {
            runningRef.current = false
            setRunning(null)
        }
    }

    async function handleError(
        sendError: unknown,
        action: RequestAction,
        id: Id,
        sessionId: string | null,
    ): Promise<MeasurementRequestResponse | null | undefined> {
        const status = sendError instanceof ApiError ? sendError.status : null
        // 401: the session has ended and RequireAuth shows the login page.
        if (status === 401) return undefined
        const title = ACTIONS[action].failed
        if (status === 404) {
            applyMeasurementRequest(id, null, sessionId)
            setError({ title, text: 'Förfrågan är inte längre tillgänglig för dig.' })
            return null
        }
        if (status === 409) {
            // Show how the request is now.
            try {
                const latest = await getMeasurementRequest(id)
                applyMeasurementRequest(id, latest, sessionId)
                setError({ title, text: 'Förfrågan har ändrats. Vi har laddat om den.' })
                return latest
            } catch (reloadError) {
                const reloadStatus = reloadError instanceof ApiError ? reloadError.status : null
                if (reloadStatus === 401) return undefined
                // A broadcast someone else took: the server lets a USER read it no more.
                if (reloadStatus === 404) {
                    applyMeasurementRequest(id, null, sessionId)
                    setError({ title, text: 'Förfrågan har ändrats och är inte längre tillgänglig för dig.' })
                    return null
                }
            }
        }
        // Without an answer the change may have been saved; a new try then shows that it is.
        setError({
            title: status === null ? ACTIONS[action].unknown : title,
            text: getErrorMessage(sendError) ?? 'Något gick fel. Försök igen.',
            retry: { action, id },
        })
        return undefined
    }

    function clearMessages() {
        setNotice(null)
        setError(null)
    }

    return { running, notice, error, run, clearMessages }
}
