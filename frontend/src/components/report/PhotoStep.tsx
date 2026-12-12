import { useEffect, useRef } from 'react'
import { hasRole, useCurrentUserRole } from '../../auth/roles'
import type { GeolocationStatus } from '../../hooks/useGeolocation'
import { CheckIcon, InfoIcon } from '../icons'
import Button from '../ui/Button'
import ErrorBanner from '../ui/ErrorBanner'
import InlineError from '../ui/InlineError'
import PhotoInput from './PhotoInput'
import type { PhotoSource, ReportPhoto } from './types'

type PhotoStepProps = {
    photo: ReportPhoto | null
    processing: boolean
    error: string | null
    locationStatus: GeolocationStatus
    onRetryLocation?: () => void
    onSelect: (file: File, source: PhotoSource) => void
    onContinue: () => void
}

const ERROR_ID = 'photo-error'

function PhotoStep({ photo, processing, error, locationStatus, onRetryLocation, onSelect, onContinue }: PhotoStepProps) {
    const locationMissing = locationStatus === 'denied' || locationStatus === 'unavailable'
    // AGENT and ADMIN may use an existing image; USER always takes a new photo. Only hides the option.
    const canPickExisting = hasRole(useCurrentUserRole(), 'AGENT')
    const reviewHeadingRef = useRef<HTMLHeadingElement>(null)
    // The button that was used disappears once a photo is chosen: move focus to "Nöjd med bilden?" instead.
    // Not on the first render, where the page header takes focus after a step change.
    const shownUrlRef = useRef(photo?.url)
    useEffect(() => {
        if (!photo || photo.url === shownUrlRef.current) return
        shownUrlRef.current = photo.url
        const frame = requestAnimationFrame(() => reviewHeadingRef.current?.focus())
        return () => cancelAnimationFrame(frame)
    }, [photo])
    const galleryInput = (
        <PhotoInput
            label="Välj bild från galleriet"
            variant="secondary"
            icon="image"
            capture={false}
            processing={processing}
            errorId={error ? ERROR_ID : undefined}
            onSelect={(file) => onSelect(file, 'gallery')}
        />
    )

    return (
        <>
            {locationMissing && (
                <ErrorBanner
                    title="Din plats saknas"
                    message={
                        locationStatus === 'denied'
                            ? 'Mätningen behöver din plats för att visa var på vägen snön mättes. Tillåt plats för den här webbplatsen i webbläsarens inställningar.'
                            : 'Din plats kunde inte hämtas. Kontrollera att platstjänster är påslagna. Plats kräver en säker anslutning (https).'
                    }
                    onRetry={onRetryLocation}
                />
            )}

            {photo ? (
                // "Nöjd med bilden?": the whole photo, so the user can judge it before going on.
                <>
                    <h2 ref={reviewHeadingRef} className="step-intro__title" tabIndex={-1}>
                        Nöjd med bilden?
                    </h2>
                    <div className="photo-review">
                        <img src={photo.url} alt="Bilden du tog av vägbanan" className="photo-review__image" />
                    </div>
                    <p className="photo-review__hint">
                        <InfoIcon />
                        <span>Vägbanan ska synas tydligt och bilden ska vara skarp.</span>
                    </p>
                </>
            ) : (
                <section className="report-card" aria-labelledby="photo-checklist-title">
                    <h2 id="photo-checklist-title" className="report-card__title">
                        Innan du tar bilden
                    </h2>
                    <ul className="report-checklist">
                        <li>
                            <CheckIcon />
                            Rikta kameran mot vägbanan
                        </li>
                        <li>
                            <CheckIcon />
                            Håll telefonen stilla
                        </li>
                    </ul>
                </section>
            )}

            {error && <InlineError id={ERROR_ID}>{error}</InlineError>}

            <div className="report-actions">
                {photo ? (
                    <>
                        <Button onClick={onContinue} disabled={processing}>
                            Använd bild
                        </Button>
                        {/* "Ta om" always opens the camera; an existing image has its own button below. */}
                        <PhotoInput
                            label="Ta om"
                            variant="secondary"
                            icon={false}
                            processing={processing}
                            errorId={error ? ERROR_ID : undefined}
                            onSelect={(file) => onSelect(file, 'camera')}
                        />
                        {canPickExisting && galleryInput}
                    </>
                ) : (
                    <>
                        <PhotoInput
                            label="Ta bild"
                            processing={processing}
                            errorId={error ? ERROR_ID : undefined}
                            onSelect={(file) => onSelect(file, 'camera')}
                        />
                        {canPickExisting && galleryInput}
                    </>
                )}
            </div>
        </>
    )
}

export default PhotoStep
