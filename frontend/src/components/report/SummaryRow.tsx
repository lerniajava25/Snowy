import type { ReactNode } from 'react'
import { PencilIcon } from '../icons'

type SummaryRowProps = {
    icon: ReactNode
    value: string
    detail?: ReactNode
    // Spoken instead of the visible text, e.g. "Ändra väglag, nu Packad snö".
    actionLabel: string
    disabled: boolean
    expanded?: boolean
    onClick: () => void
}

// One tappable row of the summary card. The pencil is only a visual hint; the whole row is the button.
export function SummaryRow({
    icon,
    value,
    detail,
    actionLabel,
    disabled,
    expanded,
    onClick,
}: SummaryRowProps) {
    return (
        <button
            type="button"
            className="summary-row"
            aria-label={actionLabel}
            aria-expanded={expanded}
            disabled={disabled}
            onClick={onClick}
        >
            <span className="summary-row__icon" aria-hidden="true">
                {icon}
            </span>
            <span className="summary-row__text">
                <span className="summary-row__value">{value}</span>
                {detail && <span className="summary-row__detail">{detail}</span>}
            </span>
            <PencilIcon className="summary-row__edit" />
        </button>
    )
}

type StaticSummaryRowProps = {
    icon: ReactNode
    value: string
    detail?: ReactNode
    // Read by screen readers before the value, for rows where only the icon says what the value is.
    hiddenLabel?: string
    // Longer text such as a comment: keeps its line breaks, icon at the first line.
    multiline?: boolean
}

// The same row without an action.
export function StaticSummaryRow({
    icon,
    value,
    detail,
    hiddenLabel,
    multiline = false,
}: StaticSummaryRowProps) {
    return (
        <div className={`summary-row summary-row--static${multiline ? ' summary-row--multiline' : ''}`}>
            <span className="summary-row__icon" aria-hidden="true">
                {icon}
            </span>
            <span className="summary-row__text">
                {hiddenLabel && <span className="visually-hidden">{hiddenLabel}: </span>}
                <span className="summary-row__value">{value}</span>
                {detail && <span className="summary-row__detail">{detail}</span>}
            </span>
        </div>
    )
}
