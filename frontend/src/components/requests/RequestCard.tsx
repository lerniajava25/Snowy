import { useId } from 'react'
import { Link } from 'react-router-dom'
import type { CurrentUserResponse, MeasurementRequestResponse, RecipientResponse } from '../../types/api'
import { formatTimeAgo } from '../../utils/format'
import { ClockIcon, MapPinIcon } from '../icons'
import Avatar from '../ui/Avatar'
import Button from '../ui/Button'
import type { RequestAction } from '../../hooks/useRequestActions'
import CardMenu from './CardMenu'
import { canAccept, canCancel, canPerform, requestPlace, requestTitle } from './requestInfo'

type RequestCardProps = {
    request: MeasurementRequestResponse
    me: CurrentUserResponse | null
    // null for a USER, who may not read other people's names.
    people: RecipientResponse[] | null
    // The action that is being sent for this card.
    running: RequestAction | null
    // An action is being sent for some card, so every other button waits.
    busy: boolean
    onAccept: () => void
    onCancel: () => void
}

// One request under Väntar or Pågår. The title is the link to the request and covers the whole card, so a tap
// anywhere opens it; the buttons lie above it. Cards are moved with the buttons only.
function RequestCard({ request, me, people, running, busy, onAccept, onCancel }: RequestCardProps) {
    const messageId = useId()
    const place = requestPlace(request)
    const title = requestTitle(request.message)
    // A short message is the title on its own; a longer one is shown under it as well. Compared with the
    // message spaced the way requestTitle spaces it, so a short message with a line break is not shown twice.
    const showMessage = title !== request.message.trim().replace(/\s+/g, ' ')
    const isMyTask = canPerform(request, me)
    const assignee =
        request.status === 'IN_PROGRESS' && !isMyTask
            ? people?.find((person) => person.id === request.assignedTo)
            : undefined

    return (
        <li className={`request-card${isMyTask ? ' request-card--mine' : ''}`}>
            <div className="request-card__top">
                <span className="request-card__meta">
                    <ClockIcon />
                    <span className="visually-hidden">Skapad </span>
                    <time dateTime={request.createdAt}>{formatTimeAgo(request.createdAt)}</time>
                </span>
                {canCancel(request, me) && (
                    <CardMenu
                        requestId={request.id}
                        describedBy={messageId}
                        disabled={busy}
                        cancelling={running === 'cancel'}
                        onCancelRequest={onCancel}
                    />
                )}
            </div>
            <h3 className="request-card__title">
                <Link id={messageId} to={`/forfragningar/${request.id}`} className="request-card__link">
                    {title}
                </Link>
            </h3>
            {showMessage && <p className="request-card__message">{request.message}</p>}
            {place && (
                <span className="request-card__meta">
                    <MapPinIcon />
                    {place}
                </span>
            )}
            {isMyTask && (
                <span className="request-card__person">
                    <span className="avatar avatar--xs request-card__me" aria-hidden="true">
                        DU
                    </span>
                    Du har uppdraget
                </span>
            )}
            {assignee && (
                <span className="request-card__person">
                    <Avatar firstName={assignee.firstName} lastName={assignee.lastName} size="xs" />
                    {assignee.firstName} {Array.from(assignee.lastName)[0]}.
                </span>
            )}
            {canAccept(request, me) && (
                <Button
                    className="button--small request-card__action"
                    onClick={onAccept}
                    loading={running === 'accept'}
                    disabled={busy}
                    aria-describedby={messageId}
                >
                    Ta uppdraget
                </Button>
            )}
            {isMyTask && (
                <Link
                    to={`/forfragningar/${request.id}/utfor`}
                    className="button button--primary button--small request-card__action"
                    data-perform={request.id}
                    aria-describedby={messageId}
                >
                    Utför mätning
                </Link>
            )}
        </li>
    )
}

export function RequestCardSkeleton() {
    return (
        <div className="request-card request-card--skeleton" aria-hidden="true">
            <span className="skeleton-line skeleton-line--small" style={{ width: 96 }} />
            <span className="skeleton-line" style={{ width: 240 }} />
            <span className="skeleton-line skeleton-line--small" style={{ width: 140 }} />
        </div>
    )
}

export default RequestCard
