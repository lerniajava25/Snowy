import { useRef } from 'react'
import type { SurfaceType } from '../../types/api'
import Button from '../ui/Button'
import SurfaceField from './SurfaceField'

type SurfaceStepProps = {
    surface: SurfaceType | null
    // The user's own description when "Annat" (UNKNOWN) is chosen.
    other: string
    // Shown after the user tried to continue without a choice, already in Swedish.
    error: string | null
    // Shown after the user tried to continue with "Annat" but no description.
    otherError: string | null
    onChange: (surface: SurfaceType) => void
    onOtherChange: (other: string) => void
    // Returns false when the choice is missing or incomplete; focus then moves to where the error is.
    onContinue: () => boolean
    onBack: () => void
}

function SurfaceStep({ surface, other, error, otherError, onChange, onOtherChange, onContinue, onBack }: SurfaceStepProps) {
    const otherSelected = surface === 'UNKNOWN'
    const fieldRef = useRef<HTMLFieldSetElement>(null)
    const otherRef = useRef<HTMLInputElement>(null)

    function handleContinue() {
        if (onContinue()) return
        // After the error has rendered, so screen readers read it with the focused control.
        requestAnimationFrame(() => {
            if (otherSelected) otherRef.current?.focus()
            else fieldRef.current?.querySelector<HTMLInputElement>('input[type=radio]')?.focus()
        })
    }

    return (
        <>
            <SurfaceField
                legend={
                    <>
                        Vilket väglag är det?<span aria-hidden="true">*</span>
                    </>
                }
                hint="Välj en av de färdiga väglagen eller ange ett eget om det inte finns."
                surface={surface}
                other={other}
                error={error}
                otherError={otherError}
                onChange={onChange}
                onOtherChange={onOtherChange}
                fieldRef={fieldRef}
                otherRef={otherRef}
            />

            <div className="report-actions">
                <Button onClick={handleContinue}>Bekräfta väglag</Button>
                <Button variant="secondary" onClick={onBack}>
                    Tillbaka
                </Button>
            </div>
        </>
    )
}

export default SurfaceStep
