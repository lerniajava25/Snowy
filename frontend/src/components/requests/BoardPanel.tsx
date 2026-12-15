import { useId, type ReactNode } from 'react'
import { boardStatusLabels, type BoardStatus } from './requestInfo'

// null while the number is unknown.
export function CountPill({ count }: { count: number | null }) {
    return count === null ? null : <span className="count-pill">{count}</span>
}

type BoardPanelProps = {
    status: BoardStatus
    count: number | null
    hint?: string
    children: ReactNode
}

// One status: a light panel with its heading, the count and the cards. Colour is only in the dot.
function BoardPanel({ status, count, hint, children }: BoardPanelProps) {
    const titleId = useId()

    return (
        <section className="board-panel" aria-labelledby={titleId}>
            <div className="board-panel__header">
                <h2 id={titleId} className="board-panel__title" tabIndex={-1} data-panel={status}>
                    <span className={`board-panel__dot board-panel__dot--${status}`} aria-hidden="true" />
                    {boardStatusLabels[status]}
                </h2>
                <CountPill count={count} />
            </div>
            {hint && <p className="board-panel__hint">{hint}</p>}
            {children}
        </section>
    )
}

export default BoardPanel
