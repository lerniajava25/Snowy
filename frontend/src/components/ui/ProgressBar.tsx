import { useId } from 'react'
import './ui.css'

type ProgressBarProps = {
    // 1-based
    current: number
    total: number
}

// Static step indicator: "Steg X av Y" above a filled bar.
function ProgressBar({ current, total }: ProgressBarProps) {
    const labelId = useId()
    const label = `Steg ${current} av ${total}`

    return (
        <div className="progress-bar">
            <p id={labelId} className="progress-bar__label">
                {label}
            </p>
            <div
                className="progress-bar__track"
                role="progressbar"
                aria-labelledby={labelId}
                aria-valuemin={0}
                aria-valuenow={current}
                aria-valuemax={total}
                aria-valuetext={label}
            >
                <div className="progress-bar__fill" style={{ width: `${(current / total) * 100}%` }} />
            </div>
        </div>
    )
}

export default ProgressBar
