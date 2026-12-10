import { hasRole, useCurrentUserRole } from '../../auth/roles'
import type { GeolocationStatus } from '../../hooks/useGeolocation'
import { CheckIcon, InfoIcon } from '../icons'
import Button from '../ui/Button'
import ErrorBanner from '../ui/ErrorBanner'
import InlineError from '../ui/InlineError'
import PhotoInput from './PhotoInput'
import type { ReportPhoto } from './types'

type PhotoStepProps = {
    photo: ReportPhoto | null
    processing: boolean
    error: string | null
    locationStatus: GeolocationStatus
    onRetryLocation?: () => void
    onSelect: (file: File) => void
    onContinue: () => void
}

const ERROR_ID = 'photo-error'

function PhotoStep({ photo, processing, error, locationStatus, onRetryLocation, onSelect, onContinue }: PhotoStepProps) {
    const locationMissing = locationStatus === 'denied' || locationStatus === 'unavailable'
    // AGENT and ADMIN may use an existing image; USER always takes a new photo. Only hides the option.
    const canPickExisting = hasRole(useCurrentUserRole(), 'AGENT')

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
                    <h2 className="step-intro__title">Nöjd med bilden?</h2>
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
                        {/* For AGENT and ADMIN "Ta om" may also pick an existing image, like the gallery button. */}
                        <PhotoInput
                            label="Ta om"
                            variant="secondary"
                            icon={false}
                            capture={!canPickExisting}
                            processing={processing}
                            errorId={error ? ERROR_ID : undefined}
                            onSelect={onSelect}
                        />
                    </>
                ) : (
                    <>
                        <PhotoInput
                            label="Ta bild"
                            processing={processing}
                            errorId={error ? ERROR_ID : undefined}
                            onSelect={onSelect}
                        />
                        {/* AGENT and ADMIN only: any existing image. */}
                        {canPickExisting && (
                            <PhotoInput
                                label="Välj bild från galleriet"
                                variant="secondary"
                                icon="image"
                                capture={false}
                                processing={processing}
                                errorId={error ? ERROR_ID : undefined}
                                onSelect={onSelect}
                            />
                        )}
                    </>
                )}
            </div>
        </>
    )
}

export default PhotoStep
