import { useRef, type KeyboardEvent } from 'react'
import { CountPill } from './BoardPanel'
import { STATUSES } from './boardView'
import { boardStatusLabels, type BoardStatus } from './requestInfo'

type StatusTabsProps = {
    selected: BoardStatus
    counts: Record<BoardStatus, number | null>
    onSelect: (status: BoardStatus) => void
}

// Tabs as in the ARIA pattern: only the selected one is in the tab order, the arrow keys move between them.
function StatusTabs({ selected, counts, onSelect }: StatusTabsProps) {
    const tabRefs = useRef(new Map<BoardStatus, HTMLButtonElement>())

    function handleKeyDown(event: KeyboardEvent) {
        const steps: Record<string, number> = { ArrowRight: 1, ArrowLeft: -1 }
        const step = steps[event.key]
        if (!step) return
        event.preventDefault()
        const next = STATUSES[(STATUSES.indexOf(selected) + step + STATUSES.length) % STATUSES.length]
        onSelect(next)
        tabRefs.current.get(next)?.focus()
    }

    return (
        <div className="report-tabs" role="tablist" aria-label="Status" onKeyDown={handleKeyDown}>
            {STATUSES.map((status) => (
                <button
                    key={status}
                    ref={(element) => {
                        if (element) tabRefs.current.set(status, element)
                    }}
                    type="button"
                    role="tab"
                    id={`board-tab-${status}`}
                    className="report-tabs__tab"
                    aria-selected={selected === status}
                    aria-controls="board-tabpanel"
                    tabIndex={selected === status ? 0 : -1}
                    onClick={() => onSelect(status)}
                >
                    {boardStatusLabels[status]}
                    <CountPill count={counts[status]} />
                </button>
            ))}
        </div>
    )
}

export default StatusTabs
