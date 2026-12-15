import { useEffect, useRef, useState } from 'react'
import type { useReportImage } from '../../hooks/useReportImage'
import { ApiError } from '../../services/api'
import { getErrorMessage } from '../../services/errorMessages'
import { getReport, replaceReportImage } from '../../services/reports'
import type { ReportResponse } from '../../types/api'
import { toResizedJpeg } from '../../utils/image'
import { CameraIcon, InfoIcon } from '../icons'
import Button from '../ui/Button'
import ErrorBanner from '../ui/ErrorBanner'
import InlineError from '../ui/InlineError'
import PhotoInput from './PhotoInput'

const ERROR_ID = 'replace-image-error'
// Sending the same image again cannot help: no access, or the image itself was refused.
const FINAL_STATUSES = [400, 403, 413, 415]

type ReplaceImageFormProps = {
    report: ReportResponse
    // The current image, shown until a new one is chosen.
    image: ReturnType<typeof useReportImage>
    // Only the author can confirm the surface again after the image was replaced.
    isAuthor: boolean
    onSaved: (report: ReportResponse) => void
    // The report had changed since it was opened. The chosen image is kept, to be saved again.
    onReloaded: (report: ReportResponse) => void
    onUnavailable: () => void
    onCancel: () => void
}

// reload: the answer to saving was lost, so the report is read again before anything else.
type SaveError = { title: string; message: string; canRetry: boolean; reload?: boolean }

function ReplaceImageForm({
    report,
    image,
    isAuthor,
    onSaved,
    onReloaded,
    onUnavailable,
    onCancel,
}: ReplaceImageFormProps) {
    const [photo, setPhoto] = useState<{ file: File; url: string } | null>(null)
    const [processing, setProcessing] = useState(false)
    const [photoError, setPhotoError] = useState<string | null>(null)
    const [saveError, setSaveError] = useState<SaveError | null>(null)
    const [saving, setSaving] = useState(false)
    // The image may have been saved without the answer arriving. The report behind this form is then out of date,
    // so the form stays open until it has been read again.
    const [stale, setStale] = useState(false)

    const bannerRef = useRef<HTMLDivElement>(null)
    const mountedRef = useRef(false)
    const photoUrlRef = useRef<string | null>(null)

    useEffect(() => {
        mountedRef.current = true
        return () => {
            mountedRef.current = false
            if (photoUrlRef.current) URL.revokeObjectURL(photoUrlRef.current)
        }
    }, [])

    useEffect(() => {
        if (saveError) bannerRef.current?.focus()
    }, [saveError])

    async function selectPhoto(file: File) {
        setProcessing(true)
        setPhotoError(null)
        setSaveError(null)
        try {
            const resized = await toResizedJpeg(file)
            if (!mountedRef.current) return
            if (photoUrlRef.current) URL.revokeObjectURL(photoUrlRef.current)
            photoUrlRef.current = URL.createObjectURL(resized)
            setPhoto({ file: resized, url: photoUrlRef.current })
        } catch {
            setPhotoError('Bilden kunde inte läsas. Ta en ny bild eller välj en annan.')
        } finally {
            setProcessing(false)
        }
    }

    async function save() {
        if (!photo || saving) return
        setSaving(true)
        setSaveError(null)
        try {
            onSaved(await replaceReportImage(report.id, report.version, photo.file))
        } catch (error) {
            await handleError(error)
        } finally {
            setSaving(false)
        }
    }

    // Reads the report and its image again after a lost answer. The chosen image is kept, to be saved again.
    async function reload() {
        setSaving(true)
        setSaveError(null)
        try {
            onReloaded(await getReport(report.id))
            setStale(false)
            setSaveError({
                title: 'Vi vet inte om bilden sparades',
                message: 'Vi har laddat om mätningen. Spara igen om bilden inte är bytt.',
                canRetry: true,
            })
        } catch (reloadError) {
            if (reloadError instanceof ApiError && reloadError.status === 401) return
            if (reloadError instanceof ApiError && reloadError.status === 404) return onUnavailable()
            setSaveError({
                title: 'Vi vet inte om bilden sparades',
                message: 'Mätningen kunde inte laddas om. Försök igen.',
                canRetry: true,
                reload: true,
            })
        } finally {
            setSaving(false)
        }
    }

    async function handleError(error: unknown) {
        const status = error instanceof ApiError ? error.status : null
        // 401: the session has ended and RequireAuth shows the login page.
        if (status === 401) return
        if (status === 404) return onUnavailable()

        const title = 'Bilden sparades inte'
        if (status === 409) {
            try {
                onReloaded(await getReport(report.id))
                // Also after a lost answer: "Spara bild" can be pressed while a reload has failed.
                setStale(false)
                setSaveError({
                    title,
                    message: 'Mätningen har ändrats sedan du öppnade den. Vi har laddat om den och din nya bild är kvar. Spara igen om du fortfarande vill byta.',
                    canRetry: false,
                })
            } catch (reloadError) {
                if (reloadError instanceof ApiError && reloadError.status === 401) return
                if (reloadError instanceof ApiError && reloadError.status === 404) return onUnavailable()
                // Saving again gives the same conflict and a new try to reload; nothing is overwritten.
                setSaveError({
                    title,
                    message: 'Mätningen har ändrats, men den kunde inte laddas om. Försök igen.',
                    canRetry: true,
                })
            }
            return
        }

        // Without a readable answer the image may have been saved anyway: read the report again.
        if (status === null || (status >= 200 && status < 300)) {
            setStale(true)
            return reload()
        }
        setSaveError({
            title,
            message: getErrorMessage(error) ?? 'Något gick fel. Försök igen.',
            canRetry: !FINAL_STATUSES.includes(status),
        })
    }

    const busy = processing || saving
    const shownUrl = photo?.url ?? image.url

    return (
        <form
            className="replace-image"
            onSubmit={(event) => {
                event.preventDefault()
                void save()
            }}
        >
            {saveError && (
                <ErrorBanner
                    ref={bannerRef}
                    title={saveError.title}
                    message={saveError.message}
                    onRetry={saveError.canRetry ? () => void (saveError.reload ? reload() : save()) : undefined}
                    retrying={saving}
                />
            )}

            <h2 className="replace-image__title" aria-live="polite">
                {photo ? 'Ny bild' : 'Nuvarande bild'}
            </h2>
            <div className="photo-review replace-image__photo">
                {shownUrl ? (
                    <img
                        src={shownUrl}
                        alt={photo ? 'Den nya bilden av vägbanan' : 'Mätningens nuvarande bild av vägbanan'}
                        className="photo-review__image"
                    />
                ) : (
                    <CameraIcon />
                )}
            </div>
            {report.surfaceType !== null && (
                <p className="photo-review__hint">
                    <InfoIcon />
                    <span>
                        {isAuthor
                            ? 'När bilden byts behöver du bekräfta väglaget igen.'
                            : 'När bilden byts är väglaget inte längre bekräftat. Bara den som gjorde mätningen kan bekräfta det igen.'}
                    </span>
                </p>
            )}
            {photoError && <InlineError id={ERROR_ID}>{photoError}</InlineError>}

            <div className="report-actions">
                <PhotoInput
                    label="Ta bild"
                    variant="secondary"
                    processing={busy}
                    errorId={photoError ? ERROR_ID : undefined}
                    onSelect={(file) => void selectPhoto(file)}
                />
                <PhotoInput
                    label="Välj bild från galleriet"
                    variant="secondary"
                    icon="image"
                    capture={false}
                    processing={busy}
                    errorId={photoError ? ERROR_ID : undefined}
                    onSelect={(file) => void selectPhoto(file)}
                />
                <Button type="submit" loading={saving} disabled={!photo || processing}>
                    Spara bild
                </Button>
                {/* Not back to a card that may show the old image. */}
                <Button variant="secondary" onClick={onCancel} disabled={saving || stale}>
                    Avbryt
                </Button>
            </div>
        </form>
    )
}

export default ReplaceImageForm
