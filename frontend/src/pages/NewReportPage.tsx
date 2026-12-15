import { useRef, useState } from 'react'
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
import { MAX_PIN_DISTANCE_M, pinDistanceError } from '../components/report/pinDistance'
import ReportSent, { RequestSent } from '../components/report/ReportSent'
import { STEP_COUNT, STEP_NUMBERS, stepLabel } from '../components/report/reportSteps'
import RequestReminder from '../components/report/RequestReminder'
import {
    hasCorrections,
    isUncertain,
    remainingCorrections,
    saveReport,
    type CreatedReport,
} from '../components/report/savedReport'
import SummaryStep from '../components/report/SummaryStep'
import SurfaceStep from '../components/report/SurfaceStep'
import {
    buildDescription,
    commentLimitWith,
    isValidCoordinates,
    MAX_COMMENT_LENGTH,
    surfaceOtherPrefix,
    type PhotoSource,
} from '../components/report/types'
import ConfirmDialog from '../components/ui/ConfirmDialog'
import PageHeader from '../components/ui/PageHeader'
import ProgressBar from '../components/ui/ProgressBar'
import { useGeolocation } from '../hooks/useGeolocation'
import { useGoBack } from '../hooks/useGoBack'
import { reloadMeasurementRequests } from '../hooks/useMeasurementRequests'
import { useReportPhoto } from '../hooks/useReportPhoto'
import { useReportPosition } from '../hooks/useReportPosition'
import { useReportSteps } from '../hooks/useReportSteps'
import { ApiError } from '../services/api'
import { getErrorMessage } from '../services/errorMessages'
import { confirmReportSurface, getReport, replaceReportImage, updateReport } from '../services/reports'
import type { MeasurementRequestResponse, ReportResponse, SurfaceType } from '../types/api'
import { parseSnowDepthCm } from '../utils/snowDepth'
import { codePointLength } from '../utils/text'
import './NewReportPage.css'

const SURFACE_REQUIRED = 'Välj ett väglag.'

type NewReportPageProps = {
    // Set when the report answers a measurement request assigned to the user (PerformRequestPage). Sending then
    // completes the request, which also creates the report, instead of creating a report on its own.
    measurementRequest?: MeasurementRequestResponse
}

// The state of the whole measurement flow lives in this page and its hooks, so nothing is lost between steps
// or when sending fails. The report is shown as sent only after the server has confirmed it.
function NewReportPage({ measurementRequest }: NewReportPageProps) {
    const navigate = useNavigate()
    const backToRequest = useGoBack(`/forfragningar/${measurementRequest?.id}`)
    const location = useGeolocation()
    const limitsPin = !hasRole(useCurrentUserRole(), 'AGENT')

    const { step, goTo, stepTitleRef, sentHeadingRef } = useReportSteps()
    const { photo, processingPhoto, photoError, setPhotoError, replacePhoto, selectPhoto } = useReportPhoto()
    const {
        position,
        positionOverride,
        here,
        pinError,
        editingPosition,
        positionError,
        setPositionError,
        closePositionEditor,
        resetPosition,
        editPosition,
        movePin,
        choosePositionOnMap,
        takeLivePosition,
    } = useReportPosition({
        location,
        photoPosition: photo?.position ?? null,
        requestedPlace: measurementRequest,
        limitsPin,
    })
    const [surface, setSurface] = useState<SurfaceType | null>(null)
    const [surfaceError, setSurfaceError] = useState<string | null>(null)
    const [surfaceOther, setSurfaceOther] = useState('')
    const [surfaceOtherError, setSurfaceOtherError] = useState<string | null>(null)
    const [depthText, setDepthText] = useState('')
    const [depthTouched, setDepthTouched] = useState(false)
    const [depthServerError, setDepthServerError] = useState<string | null>(null)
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

    const depth = parseSnowDepthCm(depthText)
    // "Annat" is sent as UNKNOWN with the user's own words first in the description, sharing its 1000 characters.
    const otherPrefix = surface === 'UNKNOWN' ? surfaceOtherPrefix(surfaceOther) : ''
    const commentLimit = commentLimitWith(otherPrefix)
    const commentLengthError =
        commentLengthChecked && codePointLength(comment) > commentLimit ? commentTooLong(commentLimit) : null

    function handleSelectPhoto(file: File, source: PhotoSource) {
        return selectPhoto(file, source, location, () => {
            // A new photo is a new observation: its own position replaces earlier adjustments.
            resetPosition()
            setSubmitError(null)
        })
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
        resetPosition()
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
                    measurementRequest,
                    uncertainImages.current,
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
                        onEditPosition={editPosition}
                        onPositionChange={movePin}
                        onChoosePositionOnMap={choosePositionOnMap}
                        onUseLivePosition={takeLivePosition}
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
