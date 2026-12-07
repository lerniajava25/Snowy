import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import DepthStep from '../components/report/DepthStep'
import PhotoStep from '../components/report/PhotoStep'
import ReportSent from '../components/report/ReportSent'
import SummaryStep from '../components/report/SummaryStep'
import {
    clearReportDraft,
    getReportDraft,
    saveReportDraft,
    type PositionOverride,
    type ReportDraft,
} from '../components/report/reportDraft'
import { isValidCoordinates, type ReportPhoto } from '../components/report/types'
import { getCurrentUser } from '../auth/session'
import ConfirmDialog from '../components/ui/ConfirmDialog'
import PageHeader from '../components/ui/PageHeader'
import ProgressBar from '../components/ui/ProgressBar'
import { useGeolocation } from '../hooks/useGeolocation'
import { ApiError } from '../services/api'
import { getErrorMessage } from '../services/errorMessages'
import { createReport } from '../services/reports'
import { ACCEPTED_IMAGE_TYPES, toResizedJpeg } from '../utils/image'
import { parseSnowDepthCm } from '../utils/snowDepth'
import './NewReportPage.css'

type Step = 'photo' | 'depth' | 'summary' | 'sent'

const STEP_TITLES: Record<Step, string> = {
    photo: 'Ta bild',
    depth: 'Hur mycket snö?',
    summary: 'Sammanfattning',
    sent: 'Mätning skickad',
}

const STEP_NUMBERS: Record<Exclude<Step, 'sent'>, number> = { photo: 1, depth: 2, summary: 3 }

// The whole measurement flow lives in this one component, so nothing is lost between steps
// or when sending fails. The report is shown as sent only after the server has confirmed it.
function NewReportPage() {
    const navigate = useNavigate()
    const location = useGeolocation()

    // A report the user was sending when their session ended, restored after signing in again.
    const [draft] = useState(getReportDraft)

    const [step, setStep] = useState<Step>(draft ? 'summary' : 'photo')
    const [photo, setPhoto] = useState<ReportPhoto | null>(() =>
        draft ? { ...draft.photo, url: URL.createObjectURL(draft.photo.file) } : null,
    )
    const [processingPhoto, setProcessingPhoto] = useState(false)
    const [photoError, setPhotoError] = useState<string | null>(null)
    const [depthText, setDepthText] = useState(draft?.depthText ?? '')
    const [depthTouched, setDepthTouched] = useState(false)
    const [depthServerError, setDepthServerError] = useState<string | null>(null)
    const [positionOverride, setPositionOverride] = useState<PositionOverride | null>(draft?.positionOverride ?? null)
    const [editingPosition, setEditingPosition] = useState(false)
    const [positionError, setPositionError] = useState<string | null>(null)
    const [comment, setComment] = useState(draft?.comment ?? '')
    const [commentError, setCommentError] = useState<string | null>(null)
    const [submitError, setSubmitError] = useState<{ message: string; uncertain: boolean } | null>(
        draft
            ? {
                  message: 'Du loggades ut innan mätningen skickades, så den sparades inte. Kontrollera uppgifterna och skicka igen.',
                  uncertain: false,
              }
            : null,
    )
    const [submitting, setSubmitting] = useState(false)
    const [confirmingCancel, setConfirmingCancel] = useState(false)

    // The preview URL of the current photo, revoked when replaced or when the page closes.
    const photoUrlRef = useRef<string | null>(photo?.url ?? null)
    useEffect(
        () => () => {
            if (photoUrlRef.current) URL.revokeObjectURL(photoUrlRef.current)
        },
        [],
    )

    const position = positionOverride?.position ?? photo?.position ?? null
    const depth = parseSnowDepthCm(depthText)

    function goTo(next: Step) {
        setStep(next)
        window.scrollTo({ top: 0 })
    }

    function replacePhoto(next: ReportPhoto | null) {
        if (photoUrlRef.current) URL.revokeObjectURL(photoUrlRef.current)
        photoUrlRef.current = next?.url ?? null
        setPhoto(next)
    }

    async function handleSelectPhoto(file: File) {
        // Time and position of the photo itself, read before the slower resizing.
        const takenAt = new Date().toISOString()
        // A stale position (the latest fix failed) is not attached; the user can choose it explicitly later.
        const photoPosition = location.stale ? null : location.position
        const photoAccuracy = location.stale ? null : location.accuracy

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
                takenAt,
                position: photoPosition,
                accuracy: photoAccuracy,
            })
            // A new photo is a new observation: its own position replaces earlier adjustments.
            setPositionOverride(null)
            setEditingPosition(false)
            setPositionError(null)
            setSubmitError(null)
            goTo('depth')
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
        if (step === 'depth') goTo('photo')
        if (step === 'summary') {
            setEditingPosition(false)
            goTo('depth')
        }
    }

    function handleClose() {
        if (step === 'sent') {
            navigate('/')
        } else if (!submitting) {
            setConfirmingCancel(true)
        }
    }

    function resetForNewReport() {
        replacePhoto(null)
        setPhotoError(null)
        setDepthText('')
        setDepthTouched(false)
        setDepthServerError(null)
        setPositionOverride(null)
        setEditingPosition(false)
        setPositionError(null)
        setComment('')
        setCommentError(null)
        setSubmitError(null)
        goTo('photo')
    }

    async function submit() {
        if (submitting || editingPosition || !photo) return
        if (!depth.valid) {
            setDepthTouched(true)
            goTo('depth')
            return
        }
        if (!isValidCoordinates(position)) return

        // Taken now: the user is cleared from the session together with the token on a 401.
        const userId = getCurrentUser()?.id
        const restorable: Omit<ReportDraft, 'userId'> = {
            photo: { file: photo.file, takenAt: photo.takenAt, position: photo.position, accuracy: photo.accuracy },
            depthText,
            positionOverride,
            comment,
        }

        setSubmitting(true)
        setSubmitError(null)
        setPositionError(null)
        setCommentError(null)
        try {
            await createReport(
                {
                    latitude: position.latitude,
                    longitude: position.longitude,
                    snowDepthCm: depth.cm,
                    // Omitted when empty, so the report has no description (null).
                    ...(comment ? { description: comment } : {}),
                },
                photo.file,
            )
            clearReportDraft()
            replacePhoto(null)
            goTo('sent')
        } catch (error) {
            // The session has ended and RequireAuth shows the login page. Keep the report for afterwards.
            if (error instanceof ApiError && error.status === 401 && userId !== undefined) {
                saveReportDraft({ userId, ...restorable })
            }
            handleSubmitError(error)
        } finally {
            setSubmitting(false)
        }
    }

    // Field errors go to the step that owns the field; everything else is a banner with retry.
    // Everything the user entered, including the photo, is kept.
    function handleSubmitError(error: unknown) {
        if (error instanceof ApiError) {
            // The session has ended; the report is kept as a draft (see submit).
            if (error.status === 401) return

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
                setDepthServerError('Snömängden godtogs inte. Ange hela centimeter, från 0 till 9 999.')
            }
            if (positionProblem) setPositionError('Platsen godtogs inte. Ändra platsen och försök igen.')
            if (commentProblem) setCommentError('Kommentaren godtogs inte. Använd högst 1 000 tecken.')

            if (imageProblem) return goTo('photo')
            if (depthProblem) return goTo('depth')
            if (positionProblem || commentProblem) return
        }

        setSubmitError({
            message: getErrorMessage(error) ?? 'Något gick fel. Försök igen.',
            // Without a readable response we cannot know whether the report was saved. A 2xx ApiError
            // means the server accepted it but the reply could not be read.
            uncertain: !(error instanceof ApiError) || (error.status >= 200 && error.status < 300),
        })
    }

    return (
        <>
            <PageHeader
                title={STEP_TITLES[step]}
                showBack={step !== 'sent'}
                onBack={handleBack}
                onClose={handleClose}
                closeLabel={step === 'sent' ? 'Stäng' : 'Avbryt mätning'}
            />

            <div className="page new-report">
                {step !== 'sent' && <ProgressBar current={STEP_NUMBERS[step]} total={3} />}

                {step === 'photo' && (
                    <PhotoStep
                        photo={photo}
                        processing={processingPhoto}
                        error={photoError}
                        locationStatus={location.status}
                        onRetryLocation={location.retry}
                        onSelect={(file) => void handleSelectPhoto(file)}
                        onContinue={() => goTo('depth')}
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
                        onContinue={() => goTo('summary')}
                        onRetake={retakePhoto}
                    />
                )}

                {step === 'summary' && photo && depth.valid && (
                    <SummaryStep
                        photo={photo}
                        position={position}
                        positionSource={positionOverride?.source ?? 'photo'}
                        editingPosition={editingPosition}
                        depthCm={depth.cm}
                        comment={comment}
                        locationStatus={location.status}
                        livePosition={location.position}
                        positionError={positionError}
                        commentError={commentError}
                        submitError={submitError}
                        submitting={submitting}
                        onRemovePhoto={retakePhoto}
                        onEditPosition={setEditingPosition}
                        onPositionChange={(next) => {
                            setPositionOverride({ position: next, source: 'manual' })
                            setPositionError(null)
                        }}
                        onUseLivePosition={() => {
                            if (location.position) {
                                setPositionOverride({ position: location.position, source: 'live' })
                                setPositionError(null)
                            }
                        }}
                        onCommentChange={(text) => {
                            setComment(text)
                            setCommentError(null)
                        }}
                        onSubmit={() => void submit()}
                        onBack={handleBack}
                    />
                )}

                {step === 'sent' && <ReportSent onHome={() => navigate('/')} onNewReport={resetForNewReport} />}
            </div>

            <ConfirmDialog
                open={confirmingCancel}
                title="Avbryta mätningen?"
                message="Bilden och uppgifterna du har fyllt i sparas inte."
                confirmLabel="Avbryt mätningen"
                cancelLabel="Fortsätt mätningen"
                confirmVariant="danger"
                onConfirm={() => {
                    setConfirmingCancel(false)
                    clearReportDraft()
                    navigate('/')
                }}
                onCancel={() => setConfirmingCancel(false)}
            />
        </>
    )
}

export default NewReportPage
