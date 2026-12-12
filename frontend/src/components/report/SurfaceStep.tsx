import { useRef } from 'react'
import type { SurfaceType } from '../../types/api'
import { surfaceChoiceLabels } from '../../types/labels'
import Button from '../ui/Button'
import InlineError from '../ui/InlineError'
import { MAX_SURFACE_OTHER_LENGTH } from './types'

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

// The user's own choice. Any AI suggestion comes later and is never preselected here.
const OPTIONS: SurfaceType[] = ['LOOSE_SNOW', 'PACKED_SNOW', 'SLUSH', 'ICE']

const ERROR_ID = 'surface-error'
const HINT_ID = 'surface-hint'
const OTHER_ID = 'surface-other'
const OTHER_COUNT_ID = 'surface-other-count'
const OTHER_ERROR_ID = 'surface-other-error'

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
            <fieldset ref={fieldRef} className="surface-field" aria-describedby={error ? `${HINT_ID} ${ERROR_ID}` : HINT_ID}>
                <legend className="surface-field__title">
                    Vilket väglag är det?<span aria-hidden="true">*</span>
                </legend>
                <p id={HINT_ID} className="report-card__text">
                    Välj en av de färdiga väglagen eller ange ett eget om det inte finns.
                </p>

                {OPTIONS.map((option) => (
                    <label key={option} className="surface-option">
                        <input
                            type="radio"
                            name="surface"
                            className="surface-option__input"
                            value={option}
                            checked={surface === option}
                            onChange={() => onChange(option)}
                            aria-invalid={error ? true : undefined}
                        />
                        <span className="surface-option__label">{surfaceChoiceLabels[option]}</span>
                    </label>
                ))}

                {/* "Annat": the text field sits in the row itself. Tapping or typing in it chooses the option;
                    only moving focus there (e.g. with Tab) does not, so the choice never changes on focus. */}
                <div className="surface-option surface-option--other">
                    {/* Its own 44×44 tap target, separate from the text field. */}
                    <label className="surface-option__radio-target">
                        <input
                            type="radio"
                            name="surface"
                            className="surface-option__input"
                            value="UNKNOWN"
                            checked={otherSelected}
                            onChange={() => onChange('UNKNOWN')}
                            aria-label={surfaceChoiceLabels.UNKNOWN}
                            aria-invalid={error ? true : undefined}
                        />
                    </label>
                    <input
                        ref={otherRef}
                        id={OTHER_ID}
                        className="surface-option__other"
                        type="text"
                        autoComplete="off"
                        maxLength={MAX_SURFACE_OTHER_LENGTH}
                        placeholder="Annat"
                        aria-label="Annat, beskriv väglaget"
                        value={other}
                        onPointerDown={() => {
                            if (!otherSelected) onChange('UNKNOWN')
                        }}
                        onChange={(event) => {
                            if (!otherSelected) onChange('UNKNOWN')
                            onOtherChange(event.target.value)
                        }}
                        aria-invalid={otherError ? true : undefined}
                        aria-describedby={
                            [otherSelected && OTHER_COUNT_ID, otherError && OTHER_ERROR_ID].filter(Boolean).join(' ') ||
                            undefined
                        }
                    />
                </div>
                {otherSelected && (
                    <p id={OTHER_COUNT_ID} className="summary-comment__count">
                        {other.length} / {MAX_SURFACE_OTHER_LENGTH} tecken
                    </p>
                )}
                {otherError && <InlineError id={OTHER_ERROR_ID}>{otherError}</InlineError>}

                {error && <InlineError id={ERROR_ID}>{error}</InlineError>}
            </fieldset>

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
