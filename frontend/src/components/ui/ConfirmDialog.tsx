import { useEffect, useId, useRef } from 'react'
import Button from './Button'
import './ui.css'

type ConfirmDialogProps = {
    open: boolean
    title: string
    message?: string
    confirmLabel: string
    cancelLabel: string
    // Use 'danger' when confirming discards something.
    confirmVariant?: 'primary' | 'danger'
    onConfirm: () => void
    // An optional second choice between confirming and cancelling.
    alternativeLabel?: string
    onAlternative?: () => void
    onCancel: () => void
}

// Modal confirmation built on the native <dialog>: focus is trapped and Escape cancels.
function ConfirmDialog({
    open,
    title,
    message,
    confirmLabel,
    cancelLabel,
    confirmVariant = 'primary',
    onConfirm,
    alternativeLabel,
    onAlternative,
    onCancel,
}: ConfirmDialogProps) {
    const dialogRef = useRef<HTMLDialogElement>(null)
    const titleId = useId()

    useEffect(() => {
        const dialog = dialogRef.current
        if (!dialog) return
        if (open && !dialog.open) dialog.showModal()
        if (!open && dialog.open) dialog.close()
    }, [open])

    return (
        <dialog
            ref={dialogRef}
            className="confirm-dialog"
            aria-labelledby={titleId}
            onCancel={(event) => {
                // Escape: let React state decide whether the dialog is open.
                event.preventDefault()
                onCancel()
            }}
        >
            <h2 id={titleId} className="confirm-dialog__title">
                {title}
            </h2>
            {message && <p className="confirm-dialog__message">{message}</p>}
            <div className="confirm-dialog__actions">
                <Button variant={confirmVariant} onClick={onConfirm}>
                    {confirmLabel}
                </Button>
                {alternativeLabel && onAlternative && (
                    <Button variant="secondary" onClick={onAlternative}>
                        {alternativeLabel}
                    </Button>
                )}
                <Button variant="secondary" onClick={onCancel} autoFocus>
                    {cancelLabel}
                </Button>
            </div>
        </dialog>
    )
}

export default ConfirmDialog
