import type { ReactNode } from 'react'
import './ui.css'

type EmptyStateProps = {
    title: string
    text: string
    // A Button or a Link styled with "button button--primary".
    action?: ReactNode
}

function EmptyState({ title, text, action }: EmptyStateProps) {
    return (
        <section className="empty-state">
            <h2>{title}</h2>
            <p className="empty-state__text">{text}</p>
            {action && <div className="empty-state__action">{action}</div>}
        </section>
    )
}

export default EmptyState
