import { useEffect, useId, useRef } from 'react'
import Button from './ui/Button'
import ErrorBanner from './ui/ErrorBanner'

type AvatarDialogProps = {
    previewUrl: string
    saving: boolean
    // Already in Swedish. The chosen picture stays, so "Spara" tries again.
    error: string | null
    onSave: () => void
    onCancel: () => void
}

// Shows the cropped picture before it is uploaded. Built on the native <dialog> like ConfirmDialog.
// Render it only while it is open.
function AvatarDialog({ previewUrl, saving, error, onSave, onCancel }: AvatarDialogProps) {
    const dialogRef = useRef<HTMLDialogElement>(null)
    const bannerRef = useRef<HTMLDivElement>(null)
    const titleId = useId()

    useEffect(() => {
        const dialog = dialogRef.current
        dialog?.showModal()
        return () => dialog?.close()
    }, [])

    useEffect(() => {
        if (error) bannerRef.current?.focus()
    }, [error])

    return (
        <dialog
            ref={dialogRef}
            className="confirm-dialog"
            aria-labelledby={titleId}
            onCancel={(event) => {
                // Escape: React state decides whether the dialog is open. An upload cannot be cancelled halfway.
                event.preventDefault()
                if (!saving) onCancel()
            }}
        >
            <h2 id={titleId} className="confirm-dialog__title">
                Ändra profilbild
            </h2>
            <p className="confirm-dialog__message">Så här kommer din profilbild att se ut.</p>
            <img src={previewUrl} alt="Förhandsvisning av din nya profilbild" className="avatar-preview" />
            {error && <ErrorBanner ref={bannerRef} title="Profilbilden sparades inte" message={error} />}
            <div className="confirm-dialog__actions">
                <Button onClick={onSave} loading={saving}>
                    Spara
                </Button>
                <Button variant="secondary" onClick={onCancel} disabled={saving}>
                    Avbryt
                </Button>
            </div>
        </dialog>
    )
}

export default AvatarDialog
