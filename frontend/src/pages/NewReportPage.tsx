import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { hasRole, useCurrentUserRole } from '../auth/roles'
import { setSignOutNotice } from '../auth/session'
import DepthStep from '../components/report/DepthStep'
import PhotoStep from '../components/report/PhotoStep'
import {
    COMMENT_REJECTED,
    commentTooLong,
    DEPTH_REJECTED,
    POSITION_REJECTED,
    SURFACE_OTHER_REQUIRED,
} from '../components/report/messages'
import ReportSent, { RequestSent } from '../components/report/ReportSent'
import RequestReminder from '../components/report/RequestReminder'
import SummaryStep from '../components/report/SummaryStep'
import SurfaceStep from '../components/report/SurfaceStep'
import {
    buildDescription,
    commentLimitWith,
    isValidCoordinates,
    MAX_COMMENT_LENGTH,
    surfaceOtherPrefix,
    type Coordinates,
    type PhotoSource,
    type ReportPhoto,
} from '../components/report/types'
import { distanceInMeters } from '../components/map/geo'
import { DEFAULT_CENTER } from '../components/map/mapSetup'
import ConfirmDialog from '../components/ui/ConfirmDialog'
import PageHeader from '../components/ui/PageHeader'
import ProgressBar from '../components/ui/ProgressBar'
import { useGeolocation } from '../hooks/useGeolocation'
import { useGoBack } from '../hooks/useGoBack'
import { reloadMeasurementRequests } from '../hooks/useMeasurementRequests'
import { ApiError } from '../services/api'
import { getErrorMessage } from '../services/errorMessages'
import { completeMeasurementRequest, getMeasurementRequest } from '../services/measurementRequests'
import { confirmReportSurface, createReport, getReport, replaceReportImage, updateReport } from '../services/reports'
import type { CreateReportRequest, Id, MeasurementRequestResponse, ReportResponse, SurfaceType, UpdateReportRequest, Version } from '../types/api'
import { ACCEPTED_IMAGE_TYPES, toResizedJpeg } from '../utils/image'
import { parseSnowDepthCm } from '../utils/snowDepth'
import { codePointLength } from '../utils/text'
import './NewReportPage.css'

type Step = 'photo' | 'surface' | 'depth' | 'summary' | 'sent'

const STEP_TITLES: Record<Exclude<Step, 'summary'>, string> = {
    photo: 'Ta bild',
    surface: 'Väglag',
    depth: 'Snödjup',
    sent: 'Klart',
}

const STEP_NUMBERS: Record<Exclude<Step, 'sent'>, number> = { photo: 1, surface: 2, depth: 3, summary: 4 }
const STEP_COUNT = 4

// "Steg 2 av 4 · Väglag", from the step alone, so errors never change it. The last step is only "Steg 4 av 4":
// its heading "Kontrollera och skicka" is right below.
function stepLabel(step: Step): string {
    if (step === 'sent') return STEP_TITLES.sent
    const number = `Steg ${STEP_NUMBERS[step]} av ${STEP_COUNT}`
    return step === 'summary' ? number : `${number} · ${STEP_TITLES[step]}`
}

const SURFACE_REQUIRED = 'Välj ett väglag.'

// A help for a USER to place the pin where they are, so it does not end up far away by mistake. Not a security
// rule and no guarantee of where a measurement was made: only this form checks it, and the API accepts any valid
// coordinates. AGENT and ADMIN get no limit here.
const MAX_PIN_DISTANCE_M = 50

// What to tell a USER whose moved pin is too far away for this form, or null when it is close enough.
function pinDistanceError(pin: Coordinates, here: Coordinates | null): string | null {
    if (!here) {
        return 'Vi har inte din position just nu, så vi kan inte jämföra platsen med var du är. Kontrollera att platstjänster är på.'
    }
    const distance = distanceInMeters(pin, here)
    if (distance <= MAX_PIN_DISTANCE_M) return null
    return `Platsen är ${Math.round(distance)} m från där du är. Välj en plats högst ${MAX_PIN_DISTANCE_M} m bort, inom cirkeln.`
}

type PositionOverride = {
    position: Coordinates
    source: 'live' | 'manual'
    // false while a position started from the map (current or default centre) awaits "Klar". Closing the map
    // any other way leaves it unaccepted, so it is never sent without the user's confirmation.
    confirmed: boolean
}

type Corrections = Omit<UpdateReportRequest, 'version'>

// A saved report. Normally only its surface is missing. When an earlier try turned out to be the one that was
// saved, corrections and image are what the user changed after it.
type CreatedReport = { id: Id; version: Version; corrections: Corrections; image: File | null }

function hasCorrections({ corrections, image }: CreatedReport): boolean {
    return Object.keys(corrections).length > 0 || image !== null
}

// The fields that differ from the saved report.
function remainingCorrections(wanted: Corrections, saved: ReportResponse): Corrections {
    return Object.fromEntries(
        Object.entries(wanted).filter(([field, value]) => saved[field as keyof Corrections] !== value),
    )
}

type NewReportPageProps = {
    // Set when the report answers a measurement request assigned to the user (PerformRequestPage). Sending then
    // completes the request, which also creates the report, instead of creating a report on its own.
    measurementRequest?: MeasurementRequestResponse
}

// No readable answer: the report may have been saved.
function isUncertain(error: unknown): boolean {
    return !(error instanceof ApiError) || (error.status >= 200 && error.status < 300)
}

// The whole measurement flow lives in this one component, so nothing is lost between steps
// or when sending fails. The report is shown as sent only after the server has confirmed it.
function NewReportPage({ measurementRequest }: NewReportPageProps) {
    const navigate = useNavigate()
    const backToRequest = useGoBack(`/forfragningar/${measurementRequest?.id}`)
    const location = useGeolocation()
    const limitsPin = !hasRole(useCurrentUserRole(), 'AGENT')

    const [step, setStep] = useState<Step>('photo')
    const [photo, setPhoto] = useState<ReportPhoto | null>(null)
    const [processingPhoto, setProcessingPhoto] = useState(false)
    const [photoError, setPhotoError] = useState<string | null>(null)
    const [surface, setSurface] = useState<SurfaceType | null>(null)
    const [surfaceError, setSurfaceError] = useState<string | null>(null)
    const [surfaceOther, setSurfaceOther] = useState('')
    const [surfaceOtherError, setSurfaceOtherError] = useState<string | null>(null)
    const [depthText, setDepthText] = useState('')
    const [depthTouched, setDepthTouched] = useState(false)
    const [depthServerError, setDepthServerError] = useState<string | null>(null)
    const [positionOverride, setPositionOverride] = useState<PositionOverride | null>(null)
    // The position the user last accepted, restored when the map editor is left with a pin that is too far away.
    const acceptedOverride = useRef<PositionOverride | null>(null)
    const [editingPosition, setEditingPosition] = useState(false)
    const [positionError, setPositionError] = useState<string | null>(null)
    const [comment, setComment] = useState('')
    const [commentError, setCommentError] = useState<string | null>(null)
    // Set when sending was stopped by a too long comment. The message itself is derived below, so it follows
    // the current limit when the "Annat" text or the choice changes, and disappears once the comment fits.
    const [commentLengthChecked, setCommentLengthChecked] = useState(false)
    const [submitError, setSubmitError] = useState<{ message: string; uncertain: boolean } | null>(null)
    const [submitting, setSubmitting] = useState(false)
    // Set once the report is saved, so a retry only confirms the surface and never creates the report (or
    // completes the measurement request) again.
    const [createdReport, setCreatedReport] = useState<CreatedReport | null>(null)
    // The images of tries to complete the request whose answer never arrived. Any of them may have been saved, so
    // they are remembered until that is known, whatever the user changes or other errors come in between.
    const uncertainImages = useRef<File[]>([])
    // The saved report as the server returned it last, for the summary on the last screen.
    const [sentReport, setSentReport] = useState<ReportResponse | null>(null)
    const [confirmingCancel, setConfirmingCancel] = useState(false)

    // After a step change, focus moves to the new step's heading, so keyboard and screen reader users hear
    // where they are (the tapped button is gone). Not on the first render. Error handling that moves focus
    // itself always stays on the same step, so it is never overridden.
    const stepTitleRef = useRef<HTMLHeadingElement>(null)
    const sentHeadingRef = useRef<HTMLHeadingElement>(null)
    const shownStepRef = useRef(step)
    useEffect(() => {
        if (step === shownStepRef.current) return
        shownStepRef.current = step
        const frame = requestAnimationFrame(() => (step === 'sent' ? sentHeadingRef : stepTitleRef).current?.focus())
        return () => cancelAnimationFrame(frame)
    }, [step])

    // The preview URL of the current photo, revoked when replaced or when the page closes.
    const photoUrlRef = useRef<string | null>(null)
    useEffect(
        () => () => {
            if (photoUrlRef.current) URL.revokeObjectURL(photoUrlRef.current)
        },
        [],
    )

    const overridePosition =
        positionOverride && (positionOverride.confirmed || editingPosition) ? positionOverride.position : null
    const position = overridePosition ?? photo?.position ?? null
    // Where the user is: the current fix, or else where the camera photo was taken.
    const here = location.position && !location.stale ? location.position : (photo?.position ?? null)
    // Only a pin the user moves is compared: the GPS positions come from the device.
    const pinError =
        limitsPin && editingPosition && positionOverride?.source === 'manual'
            ? pinDistanceError(positionOverride.position, here)
            : null
    const depth = parseSnowDepthCm(depthText)
    // "Annat" is sent as UNKNOWN with the user's own words first in the description, sharing its 1000 characters.
    const otherPrefix = surface === 'UNKNOWN' ? surfaceOtherPrefix(surfaceOther) : ''
    const commentLimit = commentLimitWith(otherPrefix)
    const commentLengthError =
        commentLengthChecked && codePointLength(comment) > commentLimit ? commentTooLong(commentLimit) : null

    function goTo(next: Step) {
        setStep(next)
        window.scrollTo({ top: 0 })
    }

    function replacePhoto(next: ReportPhoto | null) {
        if (photoUrlRef.current) URL.revokeObjectURL(photoUrlRef.current)
        photoUrlRef.current = next?.url ?? null
        setPhoto(next)
    }

    async function handleSelectPhoto(file: File, source: PhotoSource) {
        // The position of the photo itself, read before the slower resizing.
        // A gallery picture may be old and from elsewhere, so it never gets the current position; neither does a
        // stale one (the latest fix failed). The user then chooses the position in the summary.
        const attachPosition = source === 'camera' && !location.stale
        const photoPosition = attachPosition ? location.position : null
        const photoAccuracy = attachPosition ? location.accuracy : null

        // Some cameras leave the type empty; decoding decides for those.
        if (file.type && !ACCEPTED_IMAGE_TYPES.includes(file.type)) {
            setPhotoError('Bildformatet stöds inte. Använd en bild i JPEG, PNG eller WebP.')
            return
        }

        setProcessingPhoto(true)
        setPhotoError(null)
        try {
            const resized = await toResizedJpeg(file)
            replacePhoto({
                file: resized,
                url: URL.createObjectURL(resized),
                source,
                position: photoPosition,
                accuracy: photoAccuracy,
            })
            // A new photo is a new observation: its own position replaces earlier adjustments.
            setPositionOverride(null)
            acceptedOverride.current = null
            setEditingPosition(false)
            setPositionError(null)
            setSubmitError(null)
            // Stay on step 1: "Nöjd med bilden?" lets the user check the photo before going on.
            window.scrollTo({ top: 0 })
        } catch {
            setPhotoError('Bilden kunde inte läsas. Ta en ny bild eller välj en annan.')
        } finally {
            setProcessingPhoto(false)
        }
    }

    function retakePhoto() {
        replacePhoto(null)
        setPhotoError(null)
        setSubmitError(null)
        goTo('photo')
    }

    function handleBack() {
        if (submitting) return
        if (step === 'photo') setConfirmingCancel(true)
        if (step === 'surface') goTo('photo')
        if (step === 'depth') goTo('surface')
        if (step === 'summary' && !createdReport) {
            closePositionEditor()
            goTo('depth')
        }
    }

    // Leaving the map without "Klar": a pin that is too far away is never kept, the last accepted one comes back.
    function closePositionEditor() {
        if (pinError) setPositionOverride(acceptedOverride.current)
        setEditingPosition(false)
    }

    function handleClose() {
        if (!submitting) setConfirmingCancel(true)
    }

    function resetForNewReport() {
        replacePhoto(null)
        setPhotoError(null)
        setSurface(null)
        setSurfaceError(null)
        setSurfaceOther('')
        setSurfaceOtherError(null)
        setDepthText('')
        setDepthTouched(false)
        setDepthServerError(null)
        setPositionOverride(null)
        acceptedOverride.current = null
        setEditingPosition(false)
        setPositionError(null)
        setComment('')
        setCommentError(null)
        setCommentLengthChecked(false)
        setSubmitError(null)
        setCreatedReport(null)
        setSentReport(null)
        uncertainImages.current = []
        goTo('photo')
    }

    // Returns false and shows the error in the Väglag step when the choice is missing or incomplete.
    function validateSurface(): boolean {
        if (!surface) {
            setSurfaceError(SURFACE_REQUIRED)
            return false
        }
        if (surface === 'UNKNOWN' && !surfaceOther.trim()) {
            setSurfaceOtherError(SURFACE_OTHER_REQUIRED)
            return false
        }
        return true
    }

    // The button is never disabled: a tap with a missing or invalid depth shows the error instead.
    function continueFromDepth(): boolean {
        setDepthTouched(true)
        if (!depth.valid || depthServerError) return false
        goTo('summary')
        return true
    }

    function continueFromSurface(): boolean {
        if (!validateSurface()) return false
        goTo('depth')
        return true
    }

    function startSubmitting() {
        setSubmitting(true)
        setSubmitError(null)
        setPositionError(null)
        setCommentError(null)
    }

    // Two requests: the contract creates the report without a surface and confirms the surface separately.
    // The report counts as sent only when both have succeeded.
    async function submit() {
        if (submitting || editingPosition || !photo) return
        if (!surface || !validateSurface()) {
            goTo('surface')
            return
        }
        let saved = createdReport
        if (!saved) {
            if (!depth.valid) {
                setDepthTouched(true)
                goTo('depth')
                return
            }
            if (!isValidCoordinates(position)) return
            // A moved pin is compared again, in case the user has moved since "Klar". Skipped without a current
            // position; it was compared at "Klar".
            const tooFar =
                limitsPin && positionOverride?.source === 'manual' && here ? pinDistanceError(position, here) : null
            if (tooFar) {
                setPositionError(tooFar)
                return
            }
            const description = buildDescription(otherPrefix, comment)
            if (codePointLength(description) > MAX_COMMENT_LENGTH) {
                setCommentLengthChecked(true)
                return
            }

            startSubmitting()
            try {
                saved = await saveReport(
                    {
                        latitude: position.latitude,
                        longitude: position.longitude,
                        snowDepthCm: depth.cm,
                        // Omitted when empty, so the report has no description (null).
                        ...(description ? { description } : {}),
                    },
                    photo.file,
                )
                uncertainImages.current = []
                setCreatedReport(saved)
                // The request is completed now, whatever happens to the surface below.
                if (measurementRequest) reloadMeasurementRequests()
            } catch (error) {
                if (measurementRequest && isUncertain(error)) uncertainImages.current.push(photo.file)
                handleSubmitError(error)
                setSubmitting(false)
                return
            }
        } else {
            startSubmitting()
        }

        try {
            // Before the surface: a new image clears it.
            if (Object.keys(saved.corrections).length > 0) {
                const { version } = await updateReport(saved.id, { version: saved.version, ...saved.corrections })
                saved = { ...saved, version, corrections: {} }
                setCreatedReport(saved)
            }
            if (saved.image) {
                const { version } = await replaceReportImage(saved.id, saved.version, saved.image)
                saved = { ...saved, version, image: null }
                setCreatedReport(saved)
            }
            setSentReport(await confirmReportSurface(saved.id, { version: saved.version, surfaceType: surface }))
            replacePhoto(null)
            setCreatedReport(null)
            goTo('sent')
        } catch (error) {
            await handleConfirmError(error, saved)
        } finally {
            setSubmitting(false)
        }
    }

    async function saveReport(report: CreateReportRequest, image: File): Promise<CreatedReport> {
        const asSent = ({ id, version }: ReportResponse): CreatedReport => ({ id, version, corrections: {}, image: null })
        if (!measurementRequest) return asSent(await createReport(report, image))
        try {
            return asSent((await completeMeasurementRequest(measurementRequest.id, report, image)).report)
        } catch (error) {
            const isConflict = error instanceof ApiError && error.status === 409
            if (!isConflict || uncertainImages.current.length === 0) throw error
            // Only the assigned user can complete a request, so if it is completed after a lost answer, that
            // was the user's own previous try: go on with the report it created, and what was changed since.
            const latest = await getMeasurementRequest(measurementRequest.id)
            if (latest.status !== 'COMPLETED' || latest.resultReportId === null) throw error
            const saved = await getReport(latest.resultReportId)
            return {
                id: saved.id,
                version: saved.version,
                corrections: remainingCorrections({ ...report, description: report.description ?? null }, saved),
                image: uncertainImages.current.some((sent) => sent !== image) ? image : null,
            }
        }
    }

    // The report is saved; only the surface, or what was changed after a lost answer, is missing. Retrying saves
    // that again and never recreates the report.
    async function handleConfirmError(error: unknown, saved: CreatedReport) {
        // A 401 ends the session and the login page explains it; the saved report stays on the server.
        if (error instanceof ApiError && error.status === 401) return

        if (error instanceof ApiError && error.status === 409) {
            // The report changed meanwhile (e.g. AI analysis). Read the current version so the user's own retry
            // can succeed; the old request is never replayed automatically, as the contract requires.
            try {
                const latest = await getReport(saved.id)
                const current = {
                    ...saved,
                    version: latest.version,
                    corrections: remainingCorrections(saved.corrections, latest),
                }
                // An earlier attempt whose reply was lost may already have saved this very choice.
                if (latest.surfaceType === surface && !hasCorrections(current)) {
                    setSentReport(latest)
                    replacePhoto(null)
                    setCreatedReport(null)
                    goTo('sent')
                    return
                }
                setCreatedReport(current)
            } catch {
                // Keep the known version; the retry shows a new error if it is still stale.
            }
        }

        setSubmitError({
            message: 'Försök igen om en stund. Du behöver inte göra om mätningen.',
            uncertain: false,
        })
    }

    // Field errors go to the step that owns the field; everything else is a banner with retry.
    // Everything the user entered, including the photo, is kept.
    function handleSubmitError(error: unknown) {
        if (error instanceof ApiError) {
            // The session has ended and RequireAuth shows the login page, which says the measurement was
            // not sent. As the contract requires, nothing private (including the photo) is kept past the
            // end of the session, and the report is never resent automatically after signing in.
            if (error.status === 401) {
                setSignOutNotice('report-not-sent')
                return
            }

            const fields = error.fieldErrors.map((fieldError) => fieldError.field)
            const has = (name: string) => fields.some((field) => field === name || field === `report.${name}`)
            const imageProblem =
                error.status === 413 || error.status === 415 || error.code === 'INVALID_IMAGE' || has('image')
            const depthProblem = has('snowDepthCm')
            const positionProblem = has('latitude') || has('longitude')
            const commentProblem = has('description')

            if (imageProblem) {
                setPhotoError(
                    error.code === 'VALIDATION_FAILED' ? 'Bilden saknas. Ta en ny bild.' : getErrorMessage(error),
                )
            }
            if (depthProblem) {
                setDepthServerError(DEPTH_REJECTED)
            }
            if (positionProblem) setPositionError(POSITION_REJECTED)
            if (commentProblem) setCommentError(COMMENT_REJECTED)

            // The request was cancelled or changed meanwhile. Sending is never repeated automatically.
            if (error.code === 'INVALID_STATE_TRANSITION') {
                setSubmitError({
                    message:
                        'Förfrågan har ändrats, till exempel avbrutits, så mätningen kan inte skickas. Det du har fyllt i finns kvar.',
                    uncertain: false,
                })
                return
            }

            if (imageProblem) return goTo('photo')
            if (depthProblem) return goTo('depth')
            if (positionProblem || commentProblem) return
        }

        setSubmitError({
            message: getErrorMessage(error) ?? 'Något gick fel. Försök igen.',
            // Without a readable response we cannot know whether the report was saved. A 2xx ApiError
            // means the server accepted it but the reply could not be read.
            uncertain: isUncertain(error),
        })
    }

    return (
        <div className="new-report-screen">
            {/* Figma: the success screen has no top bar; its own buttons lead on. */}
            {step !== 'sent' && (
                <PageHeader
                    title={stepLabel(step)}
                    titleRef={stepTitleRef}
                    size="small"
                    // Once the report is saved, the earlier steps cannot change it any more.
                    showBack={!(step === 'summary' && createdReport)}
                    onBack={handleBack}
                    onClose={handleClose}
                    closeLabel="Avbryt mätning"
                />
            )}

            {/* The step buttons sit at the bottom of the screen, in the same place on every step. */}
            <div className="page new-report new-report--actions-bottom">
                {step !== 'sent' && <ProgressBar current={STEP_NUMBERS[step]} total={STEP_COUNT} />}

                {measurementRequest && step === 'photo' && <RequestReminder request={measurementRequest} />}

                {step === 'photo' && (
                    <PhotoStep
                        photo={photo}
                        processing={processingPhoto}
                        error={photoError}
                        locationStatus={location.status}
                        onRetryLocation={location.retry}
                        onSelect={(file, source) => void handleSelectPhoto(file, source)}
                        onContinue={() => goTo('surface')}
                    />
                )}

                {step === 'surface' && photo && (
                    <SurfaceStep
                        surface={surface}
                        other={surfaceOther}
                        error={surfaceError}
                        otherError={surfaceOtherError}
                        onChange={(next) => {
                            // A new choice clears both errors; "Annat" is checked for text again on Fortsätt.
                            if (next !== surface) setSurfaceOtherError(null)
                            setSurface(next)
                            setSurfaceError(null)
                        }}
                        onOtherChange={(text) => {
                            setSurfaceOther(text)
                            setSurfaceOtherError(null)
                        }}
                        onContinue={continueFromSurface}
                        onBack={() => goTo('photo')}
                    />
                )}

                {step === 'depth' && photo && (
                    <DepthStep
                        photoUrl={photo.url}
                        depthText={depthText}
                        touched={depthTouched}
                        serverError={depthServerError}
                        onChange={(text) => {
                            setDepthText(text)
                            setDepthTouched(true)
                            setDepthServerError(null)
                        }}
                        onBlur={() => setDepthTouched(true)}
                        onContinue={continueFromDepth}
                        onRetake={retakePhoto}
                    />
                )}

                {step === 'summary' && photo && surface && depth.valid && (
                    <SummaryStep
                        photo={photo}
                        position={position}
                        positionSource={positionOverride?.source ?? 'photo'}
                        editingPosition={editingPosition}
                        surface={surface}
                        surfaceOther={surfaceOther.trim()}
                        depthCm={depth.cm}
                        comment={comment}
                        commentLimit={commentLimit}
                        locationStatus={location.status}
                        livePosition={location.position}
                        positionError={positionError}
                        commentError={commentError ?? commentLengthError}
                        submitError={submitError}
                        savedWithoutSurface={createdReport !== null}
                        savedWithoutChanges={createdReport !== null && hasCorrections(createdReport)}
                        resendIsSafe={measurementRequest !== undefined}
                        submitting={submitting}
                        onRemovePhoto={retakePhoto}
                        allowedArea={limitsPin && here ? { center: here, radius: MAX_PIN_DISTANCE_M } : null}
                        pinError={pinError}
                        canChooseOnMap={!limitsPin || here !== null}
                        onEditPosition={(editing) => {
                            // The message next to the map says that the pin is too far away.
                            if (!editing && pinError) return
                            setEditingPosition(editing)
                            // "Klar" (or closing the map from the Plats row) accepts a position chosen on the map.
                            if (!editing && positionOverride) {
                                const accepted = { ...positionOverride, confirmed: true }
                                acceptedOverride.current = accepted
                                if (!positionOverride.confirmed) setPositionOverride(accepted)
                            }
                        }}
                        onPositionChange={(next) => {
                            // Moving the pin keeps an unaccepted map position unaccepted until "Klar".
                            setPositionOverride({ position: next, source: 'manual', confirmed: positionOverride?.confirmed ?? true })
                            setPositionError(null)
                        }}
                        onChoosePositionOnMap={() => {
                            // Starts at an earlier unaccepted pin, where the user is, the requested place, or the
                            // municipality's default centre. It stays provisional until "Klar"; the send button is disabled meanwhile.
                            // A USER starts where they are, since this form wants the pin close to it.
                            const start = positionOverride?.position ??
                                (limitsPin ? here : location.position) ??
                                measurementRequest ?? { latitude: DEFAULT_CENTER[0], longitude: DEFAULT_CENTER[1] }
                            setPositionOverride({
                                position: { latitude: start.latitude, longitude: start.longitude },
                                source: 'manual',
                                confirmed: false,
                            })
                            setPositionError(null)
                            setEditingPosition(true)
                        }}
                        onUseLivePosition={() => {
                            if (location.position) {
                                const live: PositionOverride = { position: location.position, source: 'live', confirmed: true }
                                acceptedOverride.current = live
                                setPositionOverride(live)
                                setPositionError(null)
                                setEditingPosition(false)
                            }
                        }}
                        onEditSurface={() => {
                            closePositionEditor()
                            goTo('surface')
                        }}
                        onEditDepth={() => {
                            closePositionEditor()
                            goTo('depth')
                        }}
                        onCommentChange={(text) => {
                            setComment(text)
                            setCommentError(null)
                        }}
                        onSubmit={() => void submit()}
                        onBack={handleBack}
                    />
                )}

                {step === 'sent' &&
                    (measurementRequest && sentReport && surface ? (
                        // Replace: going back must not lead into a request that is already done.
                        <RequestSent
                            headingRef={sentHeadingRef}
                            report={sentReport}
                            surface={surface}
                            onNextRequest={() => navigate('/forfragningar?visa=alla&status=vantar', { replace: true })}
                            onHome={() => navigate('/karta', { replace: true })}
                        />
                    ) : (
                        <ReportSent
                            headingRef={sentHeadingRef}
                            onHome={() => navigate('/karta')}
                            onNewReport={resetForNewReport}
                        />
                    ))}
            </div>

            <ConfirmDialog
                open={confirmingCancel}
                title="Avbryta mätningen?"
                message={
                    createdReport && hasCorrections(createdReport)
                        ? 'Mätningen är redan sparad, men utan dina senaste ändringar och väglaget.'
                        : createdReport
                          ? 'Mätningen är redan sparad, men utan det väglag du valde.'
                          : 'Bilden och uppgifterna du har fyllt i sparas inte.'
                }
                confirmLabel="Avbryt mätningen"
                cancelLabel="Fortsätt mätningen"
                confirmVariant="danger"
                onConfirm={() => {
                    setConfirmingCancel(false)
                    if (measurementRequest) backToRequest()
                    else navigate('/')
                }}
                onCancel={() => setConfirmingCancel(false)}
            />
        </div>
    )
}

export default NewReportPage
