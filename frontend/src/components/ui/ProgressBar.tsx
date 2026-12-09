import './ui.css'

type ProgressBarProps = {
    // 1-based
    current: number
    total: number
    // Spoken text, e.g. "Steg 2 av 4 · Väglag". The visible step text is shown by the page header.
    label?: string
}

// Static step indicator: one segment per step, filled up to the current one.
function ProgressBar({ current, total, label = `Steg ${current} av ${total}` }: ProgressBarProps) {
    return (
        <div
            className="progress-bar"
            role="progressbar"
            aria-label="Rapportens steg"
            aria-valuemin={0}
            aria-valuenow={current}
            aria-valuemax={total}
            aria-valuetext={label}
        >
            {Array.from({ length: total }, (_, index) => (
                <span
                    key={index}
                    className={`progress-bar__segment${index < current ? ' progress-bar__segment--done' : ''}`}
                />
            ))}
        </div>
    )
}

export default ProgressBar
