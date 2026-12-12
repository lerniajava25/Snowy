import './ui.css'

type ProgressBarProps = {
    // 1-based
    current: number
    total: number
}

// Static step indicator: one segment per step, filled up to the current one.
// Hidden from screen readers: the page header ("Steg 2 av 4 · Väglag") is the one place that announces
// the step, so it is never read twice.
function ProgressBar({ current, total }: ProgressBarProps) {
    return (
        <div className="progress-bar" aria-hidden="true">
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
