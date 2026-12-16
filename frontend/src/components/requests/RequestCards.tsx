import type { useRequestActions } from '../../hooks/useRequestActions'
import type { CurrentUserResponse, Id, MeasurementRequestResponse } from '../../types/api'
import { CheckIcon } from '../icons'
import EmptyState from '../ui/EmptyState'
import type { EmptyTexts } from './boardView'
import RequestCard, { RequestCardSkeleton } from './RequestCard'

type RequestCardsProps = {
    // null until the first load has finished.
    requests: MeasurementRequestResponse[] | null
    failed: boolean
    me: CurrentUserResponse | null
    running: ReturnType<typeof useRequestActions>['running']
    onAccept: (id: Id) => void
    onCancel: (id: Id) => void
    emptyTexts: EmptyTexts
}

// The cards under Väntar or Pågår.
function RequestCards({ requests, failed, me, running, onAccept, onCancel, emptyTexts }: RequestCardsProps) {
    if (requests === null) {
        // After a failed first load the message above the board has the retry.
        if (failed) return null
        return (
            <div className="request-list" role="status">
                <span className="visually-hidden">Hämtar uppdrag…</span>
                <RequestCardSkeleton />
                <RequestCardSkeleton />
                <RequestCardSkeleton />
            </div>
        )
    }
    if (requests.length === 0) return <EmptyState icon={<CheckIcon />} {...emptyTexts} />

    return (
        <ul className="request-list">
            {requests.map((request) => (
                <RequestCard
                    key={request.id}
                    request={request}
                    me={me}
                    running={running?.id === request.id ? running.action : null}
                    busy={running !== null}
                    onAccept={() => onAccept(request.id)}
                    onCancel={() => onCancel(request.id)}
                />
            ))}
        </ul>
    )
}

export default RequestCards
