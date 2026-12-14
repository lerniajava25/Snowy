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
export function SummaryRow({ icon, value, detail, actionLabel, disabled, expanded, onClick }: SummaryRowProps) {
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
    detail: ReactNode
}

// The same row without an action.
export function StaticSummaryRow({ icon, value, detail }: StaticSummaryRowProps) {
    return (
        <div className="summary-row summary-row--static">
            <span className="summary-row__icon" aria-hidden="true">
                {icon}
            </span>
            <span className="summary-row__text">
                <span className="summary-row__value">{value}</span>
                <span className="summary-row__detail">{detail}</span>
            </span>
        </div>
    )
}
