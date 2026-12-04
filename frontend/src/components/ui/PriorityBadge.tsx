import './ui.css'

export type Priority = 'high' | 'medium' | 'low'

const priorityLabels: Record<Priority, string> = {
    high: 'Hög',
    medium: 'Medel',
    low: 'Låg',
}

type PriorityBadgeProps = {
    priority: Priority
}

// The text label carries the meaning, so color is never the only signal.
function PriorityBadge({ priority }: PriorityBadgeProps) {
    return (
        <span className={`priority-badge priority-badge--${priority}`}>
            <span className="visually-hidden">Prioritet: </span>
            {priorityLabels[priority]}
        </span>
    )
}

export default PriorityBadge
