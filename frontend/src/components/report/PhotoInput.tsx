import type { ChangeEvent } from 'react'
import { ACCEPTED_IMAGE_TYPES } from '../../utils/image'
import { CameraIcon } from '../icons'
import Spinner from '../ui/Spinner'

type PhotoInputProps = {
    label: string
    variant?: 'primary' | 'secondary'
    processing: boolean
    errorId?: string
    // false: no capture attribute, so phones offer the photo library instead of opening the camera.
    capture?: boolean
    // false: text only, as on "Ta om".
    icon?: boolean
    onSelect: (file: File) => void
}

// A real file input inside a label styled as a button. On phones capture="environment" opens the
// rear camera; on desktop it opens a file picker. Exactly one image: no "multiple".
function PhotoInput({ label, variant = 'primary', processing, errorId, capture = true, icon = true, onSelect }: PhotoInputProps) {
    function handleChange(event: ChangeEvent<HTMLInputElement>) {
        const file = event.target.files?.[0]
        // Reset so choosing the same file again still triggers a change.
        event.target.value = ''
        if (file) onSelect(file)
    }

    return (
        <label className={`button button--${variant} photo-input`} aria-busy={processing || undefined}>
            {processing ? <Spinner decorative /> : icon && <CameraIcon />}
            {label}
            <input
                type="file"
                accept={ACCEPTED_IMAGE_TYPES.join(',')}
                capture={capture ? 'environment' : undefined}
                className="visually-hidden"
                disabled={processing}
                aria-describedby={errorId}
                onChange={handleChange}
            />
        </label>
    )
}

export default PhotoInput
