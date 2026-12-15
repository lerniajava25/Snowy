import { useEffect, useRef } from 'react'
import type { GeolocationStatus } from '../../hooks/useGeolocation'
import type { SurfaceType } from '../../types/api'
import { surfaceChoiceLabels } from '../../types/labels'
import { formatSnowDepth } from '../../utils/format'
import { MapPinIcon, PencilIcon, RoadIcon, RulerIcon } from '../icons'
import Button from '../ui/Button'
import ErrorBanner from '../ui/ErrorBanner'
import InlineError from '../ui/InlineError'
import CommentField from './CommentField'
import LocationMap from './LocationMap'
import { reportTitle } from './reportTitle'
import { StaticSummaryRow, SummaryRow } from './SummaryRow'
import { isValidCoordinates, type Coordinates, type ReportPhoto } from './types'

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
    // USER only: the circle that helps them keep the pin close, and the message when it is too far away.
    allowedArea: { center: Coordinates; radius: number } | null
    pinError: string | null
    // false when a USER has no position, since the circle then has no centre.
    canChooseOnMap: boolean
    commentError: string | null
    submitError: { message: string; uncertain: boolean } | null
    // The report is saved but its surface is not: nothing can change, only the surface is sent again.
    savedWithoutSurface: boolean
    // Also set then: an earlier try was saved, and what the user changed after it is not saved yet.
    savedWithoutChanges: boolean
    // Sending again after a lost answer can never save the measurement twice (measurement requests).
    resendIsSafe: boolean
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
    // The same title as on the sent report. How the position was found is spoken, and shown with the map.
    const title = hasPosition ? reportTitle(position) : ''
    const place = positionText(props.positionSource, photo.accuracy)
    // A gallery picture can be old and taken elsewhere, so the card says where it came from.
    const fromGallery = photo.source === 'gallery'
    const photoDetail = fromGallery ? 'Bild från galleriet' : undefined
    const placeActionLabel = `Ändra plats, nu ${title}, ${place.toLowerCase()}${fromGallery ? ', bild från galleriet' : ''}`

    return (
        <>
            <h2 className="step-intro__title">Kontrollera och skicka</h2>

            {submitError && (
                <ErrorBanner
                    ref={bannerRef}
                    title={
                        props.savedWithoutChanges
                            ? 'Mätningen är sparad, men inte dina senaste ändringar'
                            : props.savedWithoutSurface
                              ? 'Mätningen är sparad, men väglaget kunde inte sparas'
                              : submitError.uncertain
                                ? 'Vi vet inte om mätningen sparades'
                                : undefined
                    }
                    message={
                        submitError.uncertain && !props.savedWithoutSurface
                            ? `${submitError.message} ${
                                  props.resendIsSafe
                                      ? 'Du kan skicka igen. Mätningen sparas bara en gång.'
                                      : 'Kontrollera kartan efteråt: om du skickar igen kan mätningen sparas två gånger.'
                              }`
                            : submitError.message
                    }
                    onRetry={props.editingPosition ? undefined : props.onSubmit}
                    retryLabel={props.savedWithoutSurface ? 'Försök igen' : 'Skicka igen'}
                    retrying={submitting}
                />
            )}

            <section className="summary-card" aria-label="Din mätning">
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
                        value={title}
                        detail={photoDetail}
                        actionLabel={placeActionLabel}
                        disabled={submitting || locked}
                        expanded={props.editingPosition}
                        onClick={() => props.onEditPosition(!props.editingPosition)}
                    />
                ) : (
                    <StaticSummaryRow icon={<MapPinIcon />} value="Plats saknas" detail={photoDetail} />
                )}

                {(props.editingPosition || !hasPosition || positionError) && (
                    <div ref={positionPanelRef} className="summary-card__panel" tabIndex={-1}>
                        {hasPosition && props.editingPosition && (
                            <>
                                <p className="report-card__text">{place}</p>
                                <LocationMap
                                    position={position}
                                    editing
                                    allowedArea={props.allowedArea ?? undefined}
                                    onChange={props.onPositionChange}
                                />
                                <p className="report-card__text">
                                    Dra nålen eller tryck på kartan där mätningen gjordes. Du kan också flytta kartan så
                                    att ringen hamnar rätt och välja Flytta nålen till ringen.
                                    {props.allowedArea &&
                                        ` Håll nålen inom cirkeln, högst ${props.allowedArea.radius} m från där du är.`}
                                </p>
                                {props.pinError && <InlineError id="summary-pin-error">{props.pinError}</InlineError>}
                                {props.pinError && props.livePosition && (
                                    <Button variant="secondary" disabled={submitting} onClick={props.onUseLivePosition}>
                                        Använd min nuvarande position
                                    </Button>
                                )}
                                <Button
                                    variant="secondary"
                                    disabled={submitting || props.pinError !== null}
                                    onClick={() => props.onEditPosition(false)}
                                >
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
                                    {!props.canChooseOnMap &&
                                        ' För att du ska kunna välja plats på kartan behöver appen veta var du är.'}
                                </InlineError>
                                {props.livePosition && (
                                    <Button variant="secondary" disabled={submitting} onClick={props.onUseLivePosition}>
                                        Använd min nuvarande position
                                    </Button>
                                )}
                                {props.canChooseOnMap && (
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
                                )}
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

            <CommentField
                label="Vill du lägga till något?"
                comment={comment}
                limit={props.commentLimit}
                error={commentError}
                disabled={submitting || locked}
                onChange={props.onCommentChange}
            />

            <div className="report-actions">
                {/* Not disabled for a missing position: a tap moves focus to the explanation of what is missing. */}
                <Button
                    onClick={() => (hasPosition ? props.onSubmit() : positionPanelRef.current?.focus())}
                    loading={submitting}
                    disabled={props.editingPosition}
                >
                    Skicka mätning
                </Button>
                <Button variant="secondary" onClick={props.onBack} disabled={submitting || locked}>
                    Tillbaka
                </Button>
            </div>
        </>
    )
}

export default SummaryStep
