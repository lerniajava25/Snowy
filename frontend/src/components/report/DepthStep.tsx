import { useRef } from 'react'
import { parseSnowDepthCm } from '../../utils/snowDepth'
import Button from '../ui/Button'
import DepthField from './DepthField'

type DepthStepProps = {
    photoUrl: string
    depthText: string
    // Show validation errors only after the user has interacted with the field or tapped Fortsätt.
    touched: boolean
    // A server validation error for the depth, already in Swedish.
    serverError: string | null
    onChange: (text: string) => void
    onBlur: () => void
    // Returns false when the depth is not valid; the error is then shown and focus moves to the field.
    onContinue: () => boolean
    onRetake: () => void
}

const HINT_ID = 'snow-depth-hint'

function DepthStep({ photoUrl, depthText, touched, serverError, onChange, onBlur, onContinue, onRetake }: DepthStepProps) {
    const inputRef = useRef<HTMLInputElement>(null)
    const result = parseSnowDepthCm(depthText)
    const error = serverError ?? (touched && !result.valid ? result.error : null)

    return (
        <>
            <div className="step-intro">
                <h2 className="step-intro__title">
                    Hur mycket snö?<span aria-hidden="true">*</span>
                </h2>
                <p id={HINT_ID} className="report-card__text">
                    Mät snödjupet med mätstickan och ange värdet i hela centimeter.
                </p>
            </div>

            <img src={photoUrl} alt="Bilden du tog av vägbanan" className="report-photo" />

            <DepthField
                depthText={depthText}
                error={error}
                hintId={HINT_ID}
                onChange={onChange}
                onBlur={onBlur}
                inputRef={inputRef}
            />

            <div className="report-actions">
                <Button
                    onClick={() => {
                        // After the error has rendered, so screen readers read it with the field.
                        if (!onContinue()) requestAnimationFrame(() => inputRef.current?.focus())
                    }}
                >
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
