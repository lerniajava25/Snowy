import { useEffect, useRef, type ReactNode } from 'react'
import type { GeolocationStatus } from '../../hooks/useGeolocation'
import type { SurfaceType } from '../../types/api'
import { surfaceChoiceLabels } from '../../types/labels'
import { formatDayHeading, formatSnowDepth, formatTime } from '../../utils/format'
import { MapPinIcon, PencilIcon, RoadIcon, RulerIcon } from '../icons'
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
    surface: SurfaceType
    // The user's own description when surface is UNKNOWN ("Annat").
    surfaceOther: string
    depthCm: number
    comment: string
    // Characters left for the comment; an "Annat" description shares the 1000 characters.
    commentLimit: number
    locationStatus: GeolocationStatus
    // A current position the user can use when the photo was taken without one.
    livePosition: Coordinates | null
    positionError: string | null
    commentError: string | null
    submitError: { message: string; uncertain: boolean } | null
    // The report is saved but its surface is not: nothing can change, only the surface is sent again.
    savedWithoutSurface: boolean
    submitting: boolean
    onRemovePhoto: () => void
    onEditPosition: (editing: boolean) => void
    onPositionChange: (position: Coordinates) => void
    onUseLivePosition: () => void
    // Opens the map editor without a position, starting at the current or the default position.
    onChoosePositionOnMap: () => void
    onEditSurface: () => void
    onEditDepth: () => void
    onCommentChange: (comment: string) => void
    onSubmit: () => void
    onBack: () => void
}

type SummaryRowProps = {
    icon: ReactNode
    value: string
    detail?: ReactNode
    // Spoken instead of the visible text, e.g. "Ändra väglag, nu Packad snö".
    actionLabel: string
    disabled: boolean
    expanded?: boolean
    onClick: () => void
}

// One tappable row of the summary card. The pencil is only a visual hint; the whole row is the button.
function SummaryRow({ icon, value, detail, actionLabel, disabled, expanded, onClick }: SummaryRowProps) {
    return (
        <button
            type="button"
            className="summary-row"
            aria-label={actionLabel}
            aria-expanded={expanded}
            disabled={disabled}
            onClick={onClick}
        >
            <span className="summary-row__icon" aria-hidden="true">
                {icon}
            </span>
            <span className="summary-row__text">
                <span className="summary-row__value">{value}</span>
                {detail && <span className="summary-row__detail">{detail}</span>}
            </span>
            <PencilIcon className="summary-row__edit" />
        </button>
    )
}

function positionText(source: SummaryStepProps['positionSource'], accuracy: number | null): string {
    if (source === 'manual') return 'Vald plats på kartan'
    // A snapshot taken when the user chose it, not a position that follows them.
    if (source === 'live') return 'Din position när du valde den'
    return accuracy !== null ? `Din position (±${Math.round(accuracy)} m)` : 'Din position'
}

function SummaryStep(props: SummaryStepProps) {
    const { photo, position, surface, depthCm, comment, submitting, submitError, positionError, commentError } = props
    const hasPosition = isValidCoordinates(position)
    const bannerRef = useRef<HTMLDivElement>(null)
    const positionPanelRef = useRef<HTMLDivElement>(null)

    // A new send error is at the top of the page: move focus there so it scrolls into view and is read.
    useEffect(() => {
        if (submitError) bannerRef.current?.focus()
    }, [submitError])
    // Once the report is saved, everything is locked: the description may already contain the "Annat" text.
    const locked = props.savedWithoutSurface
    const surfaceLabel =
        surface === 'UNKNOWN' && props.surfaceOther
            ? `${surfaceChoiceLabels[surface]}: ${props.surfaceOther}`
            : surfaceChoiceLabels[surface]
    const depthLabel = formatSnowDepth(depthCm)
    const place = positionText(props.positionSource, photo.accuracy)
    // Camera: when the photo was taken, e.g. "Idag, 13:00". A gallery picture's real time is unknown.
    const fromGallery = photo.source === 'gallery'
    const photoTimeText = `${formatDayHeading(photo.takenAt)}, ${formatTime(photo.takenAt)}`
    const photoDetail = fromGallery ? 'Bild från galleriet' : <time dateTime={photo.takenAt}>{photoTimeText}</time>
    const placeActionLabel = fromGallery
        ? `Ändra plats, nu ${place}, bild från galleriet`
        : `Ändra plats, nu ${place}, bilden togs ${photoTimeText.toLowerCase()}`

    return (
        <>
            {/* Under the step header "Kontrollera och skicka", so the heading is never repeated. */}
            {submitError && (
                <ErrorBanner
                    ref={bannerRef}
                    title={
                        props.savedWithoutSurface
                            ? 'Rapporten är sparad, men väglaget kunde inte sparas'
                            : submitError.uncertain
                              ? 'Vi vet inte om mätningen sparades'
                              : undefined
                    }
                    message={
                        submitError.uncertain && !props.savedWithoutSurface
                            ? `${submitError.message} Kontrollera kartan efteråt: om du skickar igen kan mätningen sparas två gånger.`
                            : submitError.message
                    }
                    onRetry={props.editingPosition ? undefined : props.onSubmit}
                    retryLabel={props.savedWithoutSurface ? 'Försök igen' : 'Skicka igen'}
                    retrying={submitting}
                />
            )}

            <section className="summary-card" aria-label="Din rapport">
                <div className="summary-card__photo">
                    <img src={photo.url} alt="Bilden du tog av vägbanan" className="summary-card__image" />
                    <button
                        type="button"
                        className="icon-button close-button summary-card__change-photo"
                        aria-label="Byt bild"
                        disabled={submitting || locked}
                        onClick={props.onRemovePhoto}
                    >
                        <PencilIcon />
                    </button>
                </div>

                {hasPosition ? (
                    <SummaryRow
                        icon={<MapPinIcon />}
                        value={place}
                        detail={photoDetail}
                        actionLabel={placeActionLabel}
                        disabled={submitting || locked}
                        expanded={props.editingPosition}
                        onClick={() => props.onEditPosition(!props.editingPosition)}
                    />
                ) : (
                    <div className="summary-row summary-row--static">
                        <span className="summary-row__icon" aria-hidden="true">
                            <MapPinIcon />
                        </span>
                        <span className="summary-row__text">
                            <span className="summary-row__value">Plats saknas</span>
                            <span className="summary-row__detail">{photoDetail}</span>
                        </span>
                    </div>
                )}

                {(props.editingPosition || !hasPosition || positionError) && (
                    <div ref={positionPanelRef} className="summary-card__panel" tabIndex={-1}>
                        {hasPosition && props.editingPosition && (
                            <>
                                <LocationMap position={position} editing onChange={props.onPositionChange} />
                                <p className="report-card__text">
                                    Dra nålen eller tryck på kartan där mätningen gjordes. Du kan också flytta kartan så
                                    att ringen hamnar rätt och välja Flytta nålen till ringen.
                                </p>
                                <Button variant="secondary" disabled={submitting} onClick={() => props.onEditPosition(false)}>
                                    Klar
                                </Button>
                            </>
                        )}
                        {!hasPosition && (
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
                                    <Button variant="secondary" disabled={submitting} onClick={props.onUseLivePosition}>
                                        Använd min nuvarande position
                                    </Button>
                                )}
                                <Button
                                    variant="secondary"
                                    disabled={submitting}
                                    onClick={() => {
                                        props.onChoosePositionOnMap()
                                        // The button is replaced by the map: keep focus in the panel.
                                        requestAnimationFrame(() => positionPanelRef.current?.focus())
                                    }}
                                >
                                    Välj plats på kartan
                                </Button>
                            </>
                        )}
                        {positionError && <InlineError id="summary-position-server-error">{positionError}</InlineError>}
                    </div>
                )}

                <SummaryRow
                    icon={<RoadIcon />}
                    value={surfaceLabel}
                    actionLabel={`Ändra väglag, nu ${surfaceLabel}`}
                    disabled={submitting || locked}
                    onClick={props.onEditSurface}
                />
                <SummaryRow
                    icon={<RulerIcon />}
                    value={depthLabel}
                    actionLabel={`Ändra snödjup, nu ${depthLabel}`}
                    disabled={submitting || locked}
                    onClick={props.onEditDepth}
                />
            </section>

            <div className="text-field summary-comment-field">
                <label htmlFor="summary-comment" className="summary-comment__title">
                    Vill du lägga till något?
                </label>
                <p id="summary-comment-hint" className="report-card__text">
                    Kommentaren är frivillig men den kan hjälpa oss att få en klarare bild av mätningen.
                </p>
                <textarea
                    id="summary-comment"
                    className="text-field__input summary-comment"
                    rows={1}
                    maxLength={props.commentLimit}
                    placeholder="T.ex. snödrev vid bron"
                    value={comment}
                    disabled={submitting || locked}
                    onChange={(event) => props.onCommentChange(event.target.value)}
                    aria-invalid={commentError ? true : undefined}
                    aria-describedby={
                        commentError
                            ? 'summary-comment-hint summary-comment-count summary-comment-error'
                            : 'summary-comment-hint summary-comment-count'
                    }
                />
                <p id="summary-comment-count" className="summary-comment__count">
                    {comment.length} / {props.commentLimit} tecken
                </p>
                {commentError && <InlineError id="summary-comment-error">{commentError}</InlineError>}
            </div>

            <div className="report-actions">
                {/* Not disabled for a missing position: a tap moves focus to the explanation of what is missing. */}
                <Button
                    onClick={() => (hasPosition ? props.onSubmit() : positionPanelRef.current?.focus())}
                    loading={submitting}
                    disabled={props.editingPosition}
                >
                    Skicka rapport
                </Button>
                <Button variant="secondary" onClick={props.onBack} disabled={submitting || locked}>
                    Tillbaka
                </Button>
            </div>
        </>
    )
}

export default SummaryStep
