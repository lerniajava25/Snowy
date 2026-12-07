import { MAX_SNOW_DEPTH_CM, parseSnowDepthCm, stepSnowDepthCm } from '../../utils/snowDepth'
import { MinusIcon, PlusIcon } from '../icons'
import Button from '../ui/Button'
import InlineError from '../ui/InlineError'

type DepthStepProps = {
    photoUrl: string
    depthText: string
    // Show validation errors only after the user has interacted with the field.
    touched: boolean
    // A server validation error for the depth, already in Swedish.
    serverError: string | null
    onChange: (text: string) => void
    onBlur: () => void
    onContinue: () => void
    onRetake: () => void
}

const INPUT_ID = 'snow-depth'
const ERROR_ID = 'snow-depth-error'

function DepthStep({ photoUrl, depthText, touched, serverError, onChange, onBlur, onContinue, onRetake }: DepthStepProps) {
    const result = parseSnowDepthCm(depthText)
    const error = serverError ?? (touched && !result.valid ? result.error : null)
    const currentCm = result.valid ? result.cm : 0

    return (
        <>
            <img src={photoUrl} alt="Bilden du tog av vägbanan" className="report-photo" />

            <div className="depth-field">
                <label htmlFor={INPUT_ID} className="text-field__label">
                    Snömängd i centimeter
                </label>
                <div className="depth-field__controls">
                    <button
                        type="button"
                        className="depth-field__step"
                        aria-label="Minska med 1 cm"
                        disabled={!result.valid || currentCm <= 0}
                        onClick={() => onChange(stepSnowDepthCm(currentCm, -1))}
                    >
                        <MinusIcon />
                    </button>
                    <div className="depth-field__input-wrapper">
                        <input
                            id={INPUT_ID}
                            className="text-field__input depth-field__input"
                            type="text"
                            inputMode="numeric"
                            autoComplete="off"
                            value={depthText}
                            onChange={(event) => onChange(event.target.value)}
                            onBlur={onBlur}
                            aria-invalid={error ? true : undefined}
                            aria-describedby={error ? ERROR_ID : undefined}
                        />
                        <span className="depth-field__unit" aria-hidden="true">
                            cm
                        </span>
                    </div>
                    <button
                        type="button"
                        className="depth-field__step"
                        aria-label="Öka med 1 cm"
                        disabled={currentCm >= MAX_SNOW_DEPTH_CM}
                        onClick={() => onChange(stepSnowDepthCm(currentCm, 1))}
                    >
                        <PlusIcon />
                    </button>
                </div>
                {error && <InlineError id={ERROR_ID}>{error}</InlineError>}
            </div>

            <div className="report-actions">
                <Button onClick={onContinue} disabled={!result.valid || serverError !== null}>
                    Fortsätt
                </Button>
                <Button variant="secondary" onClick={onRetake}>
                    Ta om
                </Button>
            </div>
        </>
    )
}

export default DepthStep
