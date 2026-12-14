import type { Ref } from 'react'
import { MAX_SNOW_DEPTH_CM, parseSnowDepthCm, stepSnowDepthCm } from '../../utils/snowDepth'
import { MinusIcon, PlusIcon } from '../icons'
import InlineError from '../ui/InlineError'

type DepthFieldProps = {
    depthText: string
    // Already in Swedish; null when there is nothing to show.
    error: string | null
    // The id of the help text the page shows with the field.
    hintId: string
    // An older depth with decimals, still untouched: − and + then go to the nearest whole centimetre.
    decimalCm?: number
    disabled?: boolean
    onChange: (text: string) => void
    onBlur: () => void
    inputRef: Ref<HTMLInputElement>
}

const INPUT_ID = 'snow-depth'
const ERROR_ID = 'snow-depth-error'

// − [ input cm ] +, in whole centimetres.
function DepthField({ depthText, error, hintId, decimalCm, disabled, onChange, onBlur, inputRef }: DepthFieldProps) {
    const result = parseSnowDepthCm(depthText)
    const knownCm = result.valid ? result.cm : decimalCm
    const currentCm = knownCm ?? 0

    return (
        <div className="depth-field">
            <label htmlFor={INPUT_ID} className="text-field__label">
                Snödjup (cm)
            </label>
            <div className="depth-field__controls">
                <button
                    type="button"
                    className="depth-field__step"
                    aria-label="Minska snödjup"
                    disabled={disabled || knownCm === undefined || currentCm <= 0}
                    onClick={() => onChange(stepSnowDepthCm(Math.ceil(currentCm), -1))}
                >
                    <MinusIcon />
                </button>
                <div className="depth-field__input-wrapper">
                    <input
                        ref={inputRef}
                        id={INPUT_ID}
                        className="text-field__input depth-field__input"
                        type="text"
                        inputMode="numeric"
                        autoComplete="off"
                        value={depthText}
                        disabled={disabled}
                        onChange={(event) => onChange(event.target.value)}
                        onBlur={onBlur}
                        aria-invalid={error ? true : undefined}
                        aria-describedby={error ? `${hintId} ${ERROR_ID}` : hintId}
                    />
                    <span className="depth-field__unit" aria-hidden="true">
                        cm
                    </span>
                </div>
                <button
                    type="button"
                    className="depth-field__step"
                    aria-label="Öka snödjup"
                    disabled={disabled || currentCm >= MAX_SNOW_DEPTH_CM}
                    onClick={() => onChange(stepSnowDepthCm(Math.floor(currentCm), 1))}
                >
                    <PlusIcon />
                </button>
            </div>
            {error && <InlineError id={ERROR_ID}>{error}</InlineError>}
        </div>
    )
}

export default DepthField
