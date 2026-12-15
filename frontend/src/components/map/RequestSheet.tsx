import { useEffect, useRef, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import type { MeasurementRequestResponse } from '../../types/api'
import { formatTimeAgo } from '../../utils/format'
import { CheckIcon, ClockIcon, CloseIcon, MapPinIcon, ProfileIcon } from '../icons'
import RequestStatusBadge from '../requests/RequestStatusBadge'
import { claimText, requestPlace, type ClaimState } from '../requests/requestInfo'
import Button from '../ui/Button'

type RequestSheetProps = {
    request: MeasurementRequestResponse
    // Whether it has been taken, and by whom (claimState in requestInfo.ts).
    state: ClaimState
    // Short name of who has taken it, if known.
    claimant: string | null
    // Only where the user may do it here: USER acts from the map, AGENT and ADMIN open the request first.
    canAccept: boolean
    canPerform: boolean
    accepting: boolean
    onAccept: () => void
    onClose: () => void
    // Messages about what the user just did, shown under the header.
    notice?: ReactNode
}

// The sheet for a request pin: what to measure, and the way on.
function RequestSheet({ request, state, claimant, canAccept, canPerform, accepting, onAccept, onClose, notice }: RequestSheetProps) {
    const headingRef = useRef<HTMLHeadingElement>(null)
    const details = [requestPlace(request), formatTimeAgo(request.createdAt)].filter(Boolean)

    // Move focus into the sheet when it opens, so keyboard and screen reader users land on it.
    useEffect(() => {
        headingRef.current?.focus()
    }, [])

    return (
        <>
            <div className="sheet__header sheet__header--request">
                <RequestStatusBadge status={request.status} />
                <button type="button" className="icon-button close-button sheet__close" onClick={onClose} aria-label="Stäng">
                    <CloseIcon />
                </button>
            </div>
            {notice}
            <div className="request-sheet__text">
                <h2 ref={headingRef} tabIndex={-1} className="sheet__title request-sheet__message">
                    {request.message}
                </h2>
                <p className="request-sheet__details">
                    <MapPinIcon />
                    {details.join(' · ')}
                </p>
                {/* Same symbols as the badge on the map pin. */}
                <p className={`request-sheet__details request-sheet__claim request-sheet__claim--${state}`}>
                    {state === 'mine' ? <CheckIcon /> : state === 'other' ? <ProfileIcon /> : <ClockIcon />}
                    {claimText(state, claimant)}
                </p>
            </div>
            <div className="request-sheet__actions">
                {canAccept && (
                    <Button onClick={onAccept} loading={accepting}>
                        Ta uppdraget
                    </Button>
                )}
                {canPerform && (
                    <Link
                        to={`/forfragningar/${request.id}/utfor`}
                        className="button button--primary"
                        data-perform={request.id}
                    >
                        Utför mätning
                    </Link>
                )}
                <Link to={`/forfragningar/${request.id}`} className="button button--secondary">
                    Visa uppdraget
                </Link>
            </div>
        </>
    )
}

export default RequestSheet
