import { useEffect, useRef } from 'react'
import { MapPinIcon } from '../icons'
import Button from '../ui/Button'
import type { Area } from './areas'

type OutsideAreaCardProps = {
    nearestArea: Area
    // The card stays visible while retrying; the new position then decides which sheet shows.
    onRetry: () => void
    retrying?: boolean
    onDismiss: () => void
}

// "Utanför område": information only. The backend does not enforce areas, so this never blocks
// reporting: there is no overlay, the map stays usable and "Avbryt" leads to the "Ny rapport" button.
function OutsideAreaCard({ nearestArea, onRetry, retrying = false, onDismiss }: OutsideAreaCardProps) {
    const headingRef = useRef<HTMLHeadingElement>(null)

    useEffect(() => {
        headingRef.current?.focus()
    }, [])

    return (
        <div className="outside-card">
            <span className="outside-card__symbol" aria-hidden="true">
                <MapPinIcon />
            </span>
            <h2 ref={headingRef} tabIndex={-1} className="sheet__title outside-card__title">
                Du är utanför ditt område
            </h2>
            <p className="outside-card__text">
                Det ser ut som att du är utanför {nearestArea.name}. Du kan ändå skicka en rapport från platsen där du
                står.
            </p>
            <div className="outside-card__actions">
                <Button className="sheet__action" onClick={onRetry} loading={retrying}>
                    Försök igen
                </Button>
                <button type="button" className="text-button" onClick={onDismiss}>
                    Avbryt
                </button>
            </div>
        </div>
    )
}

export default OutsideAreaCard
