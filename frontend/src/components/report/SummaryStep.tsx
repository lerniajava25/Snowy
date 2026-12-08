import type { GeolocationStatus } from '../../hooks/useGeolocation'
import { formatDateTime, formatSnowDepth } from '../../utils/format'
import { CloseIcon } from '../icons'
import Button from '../ui/Button'
import ErrorBanner from '../ui/ErrorBanner'
import InlineError from '../ui/InlineError'
import LocationMap from './LocationMap'
import { isValidCoordinates, type Coordinates, type ReportPhoto } from './types'

// Contract: description is at most 1000 characters.
export const MAX_COMMENT_LENGTH = 1000

type SummaryStepProps = {
    photo: ReportPhoto
    position: Coordinates | null
    // photo: GPS when the photo was taken; live: GPS chosen later; manual: pin moved by the user.
    positionSource: 'photo' | 'live' | 'manual'
    editingPosition: boolean
    depthCm: number
    comment: string
    locationStatus: GeolocationStatus
    // A current position the user can use when the photo was taken without one.
    livePosition: Coordinates | null
    positionError: string | null
    commentError: string | null
    submitError: { message: string; uncertain: boolean } | null
    submitting: boolean
    onRemovePhoto: () => void
    onEditPosition: (editing: boolean) => void
    onPositionChange: (position: Coordinates) => void
    onUseLivePosition: () => void
    onCommentChange: (comment: string) => void
    onSubmit: () => void
    onBack: () => void
}

function SummaryStep(props: SummaryStepProps) {
    const { photo, position, depthCm, comment, submitting, submitError, positionError, commentError } = props
    const hasPosition = isValidCoordinates(position)

    return (
        <>
            <div className="summary-photo">
                <img src={photo.url} alt="Bilden du tog av vägbanan" className="summary-photo__image" />
                <button
                    type="button"
                    className="icon-button close-button summary-photo__remove"
                    aria-label="Ta bort bilden och ta en ny"
                    disabled={submitting}
                    onClick={props.onRemovePhoto}
                >
                    <CloseIcon />
                </button>
            </div>

            <section className="report-card" aria-labelledby="summary-location-title">
                <h2 id="summary-location-title" className="report-card__title">
                    Plats
                </h2>
                {hasPosition ? (
                    <>
                        <LocationMap
                            position={position}
                            editing={props.editingPosition}
                            onChange={props.onPositionChange}
                        />
                        <p className="report-card__text">
                            {props.editingPosition
                                ? 'Dra nålen eller tryck på kartan där mätningen gjordes. Du kan också flytta kartan så att ringen hamnar rätt och välja Flytta nålen till ringen.'
                                : props.positionSource === 'manual'
                                  ? 'Platsen är ändrad för hand.'
                                  : props.positionSource === 'live'
                                    ? 'Din position när du valde den, inte när bilden togs.'
                                    : photo.accuracy !== null
                                      ? `Från din position när bilden togs (±${Math.round(photo.accuracy)} m).`
                                      : 'Från din position när bilden togs.'}
                        </p>
                        <Button
                            variant="secondary"
                            disabled={submitting}
                            onClick={() => props.onEditPosition(!props.editingPosition)}
                        >
                            {props.editingPosition ? 'Klar' : 'Ändra plats'}
                        </Button>
                    </>
                ) : (
                    <>
                        <InlineError id="summary-position-error">
                            Mätningen kan inte skickas utan plats. Platsen behövs för att visa var på vägen snön
                            mättes.{' '}
                            {props.locationStatus === 'denied'
                                ? 'Tillåt plats för den här webbplatsen i webbläsarens inställningar.'
                                : props.livePosition
                                  ? 'Din position är nu tillgänglig.'
                                  : 'Vi försöker fortfarande hämta din position.'}
                        </InlineError>
                        {props.livePosition && (
                            <Button
                                variant="secondary"
                                disabled={submitting}
                                onClick={props.onUseLivePosition}
                            >
                                Använd min nuvarande position
                            </Button>
                        )}
                    </>
                )}
                {positionError && <InlineError id="summary-position-server-error">{positionError}</InlineError>}
            </section>

            <section className="report-card" aria-labelledby="summary-details-title">
                <h2 id="summary-details-title" className="report-card__title">
                    Mätning
                </h2>
                <dl className="summary-details">
                    <dt>Bilden togs</dt>
                    <dd>
                        <time dateTime={photo.takenAt}>{formatDateTime(photo.takenAt)}</time>
                    </dd>
                    <dt>Snömängd</dt>
                    <dd>{formatSnowDepth(depthCm)}</dd>
                </dl>
            </section>

            <div className="text-field">
                <label htmlFor="summary-comment" className="text-field__label">
                    Kommentar (frivilligt)
                </label>
                <textarea
                    id="summary-comment"
                    className="text-field__input summary-comment"
                    rows={3}
                    maxLength={MAX_COMMENT_LENGTH}
                    value={comment}
                    disabled={submitting}
                    onChange={(event) => props.onCommentChange(event.target.value)}
                    aria-invalid={commentError ? true : undefined}
                    aria-describedby={commentError ? 'summary-comment-count summary-comment-error' : 'summary-comment-count'}
                />
                <p id="summary-comment-count" className="summary-comment__count">
                    {comment.length} / {MAX_COMMENT_LENGTH} tecken
                </p>
                {commentError && <InlineError id="summary-comment-error">{commentError}</InlineError>}
            </div>

            {submitError && (
                <ErrorBanner
                    title={submitError.uncertain ? 'Vi vet inte om mätningen sparades' : undefined}
                    message={
                        submitError.uncertain
                            ? `${submitError.message} Kontrollera kartan efteråt: om du skickar igen kan mätningen sparas två gånger.`
                            : submitError.message
                    }
                    onRetry={props.editingPosition ? undefined : props.onSubmit}
                    retryLabel="Skicka igen"
                    retrying={submitting}
                />
            )}

            <div className="report-actions">
                <Button onClick={props.onSubmit} loading={submitting} disabled={!hasPosition || props.editingPosition}>
                    Slutför mätning
                </Button>
                <Button variant="secondary" onClick={props.onBack} disabled={submitting}>
                    Tillbaka
                </Button>
            </div>
        </>
    )
}

export default SummaryStep
