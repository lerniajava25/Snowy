import { useEffect, useRef, useState } from 'react'
import type { PhotoSource, ReportPhoto } from '../components/report/types'
import { ACCEPTED_IMAGE_TYPES, toResizedJpeg } from '../utils/image'
import type { useGeolocation } from './useGeolocation'

// The photo of a new measurement: checked, resized and kept with the position where it was taken.
export function useReportPhoto() {
    const [photo, setPhoto] = useState<ReportPhoto | null>(null)
    const [processingPhoto, setProcessingPhoto] = useState(false)
    const [photoError, setPhotoError] = useState<string | null>(null)

    // The preview URL of the current photo, revoked when replaced or when the page closes.
    const photoUrlRef = useRef<string | null>(null)
    useEffect(
        () => () => {
            if (photoUrlRef.current) URL.revokeObjectURL(photoUrlRef.current)
        },
        [],
    )

    function replacePhoto(next: ReportPhoto | null) {
        if (photoUrlRef.current) URL.revokeObjectURL(photoUrlRef.current)
        photoUrlRef.current = next?.url ?? null
        setPhoto(next)
    }

    // onReplaced runs together with the new photo, so the page resets what belonged to the old one at once.
    async function selectPhoto(
        file: File,
        source: PhotoSource,
        location: ReturnType<typeof useGeolocation>,
        onReplaced: () => void,
    ) {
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
            onReplaced()
            // Stay on step 1: "Nöjd med bilden?" lets the user check the photo before going on.
            window.scrollTo({ top: 0 })
        } catch {
            setPhotoError('Bilden kunde inte läsas. Ta en ny bild eller välj en annan.')
        } finally {
            setProcessingPhoto(false)
        }
    }

    return { photo, processingPhoto, photoError, setPhotoError, replacePhoto, selectPhoto }
}
