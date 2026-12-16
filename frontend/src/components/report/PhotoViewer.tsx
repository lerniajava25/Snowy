import { useEffect, useRef } from 'react'
import { CloseIcon } from '../icons'

type PhotoViewerProps = {
    url: string
    alt: string
    onClose: () => void
}

// The whole photo, uncropped, in a popup over the page. Built on the native <dialog>: focus is trapped and Escape closes.
// Render it only while it is open.
function PhotoViewer({ url, alt, onClose }: PhotoViewerProps) {
    const dialogRef = useRef<HTMLDialogElement>(null)

    useEffect(() => {
        const dialog = dialogRef.current
        dialog?.showModal()
        return () => dialog?.close()
    }, [])

    return (
        <dialog
            ref={dialogRef}
            className="photo-viewer"
            aria-label={alt}
            onCancel={(event) => {
                // Escape: let React state decide whether the viewer is open.
                event.preventDefault()
                onClose()
            }}
        >
            <img src={url} alt={alt} className="photo-viewer__image" />
            <button
                type="button"
                className="icon-button close-button photo-viewer__close"
                aria-label="Stäng bilden"
                onClick={onClose}
            >
                <CloseIcon />
            </button>
        </dialog>
    )
}

export default PhotoViewer
