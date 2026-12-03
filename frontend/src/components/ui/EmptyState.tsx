import type { ReactNode } from 'react'
import './ui.css'

type EmptyStateProps = {
    title: string
    text: string
    // A Button or a Link styled with "button button--primary".
    action?: ReactNode
    // Decorative image above the title; the text carries the meaning, so alt is empty.
    illustration?: string
}

function EmptyState({ title, text, action, illustration }: EmptyStateProps) {
    return (
        <section className="empty-state">
            {illustration && <img src={illustration} alt="" className="empty-state__illustration" />}
            <h2>{title}</h2>
            <p className="empty-state__text">{text}</p>
            {action && <div className="empty-state__action">{action}</div>}
        </section>
    )
}

export default EmptyState
