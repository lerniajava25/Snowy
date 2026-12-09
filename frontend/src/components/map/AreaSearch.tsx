import { useEffect, useId, useState, type KeyboardEvent } from 'react'
import { SearchIcon } from '../icons'
import { AREAS, type Area } from './areas'

type AreaSearchProps = {
    onSelect: (area: Area) => void
}

// Client-side search over the local areas list (no request is sent).
// ARIA combobox pattern: focus stays in the input, arrow keys move the active option,
// Enter chooses it and Escape closes the list (or clears the text when the list is closed).
function AreaSearch({ onSelect }: AreaSearchProps) {
    const id = useId()
    const inputId = `${id}-input`
    const listId = `${id}-list`
    const [query, setQuery] = useState('')
    const [open, setOpen] = useState(false)
    const [activeIndex, setActiveIndex] = useState(-1)

    const normalized = query.trim().toLocaleLowerCase('sv-SE')
    const matches = AREAS.filter((area) => area.name.toLocaleLowerCase('sv-SE').includes(normalized)).sort((a, b) =>
        a.name.localeCompare(b.name, 'sv-SE'),
    )
    const activeOption = open && activeIndex >= 0 ? matches[activeIndex] : undefined
    const activeOptionId = activeOption ? `${id}-${activeOption.id}` : undefined

    // The list is height-capped, so keep the option moved to with the arrow keys in view.
    useEffect(() => {
        if (activeOptionId) document.getElementById(activeOptionId)?.scrollIntoView({ block: 'nearest' })
    }, [activeOptionId])

    function choose(area: Area) {
        onSelect(area)
        setQuery('')
        setOpen(false)
        setActiveIndex(-1)
    }

    function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault()
            if (!open) {
                setOpen(true)
                setActiveIndex(event.key === 'ArrowDown' ? 0 : matches.length - 1)
                return
            }
            if (matches.length === 0) return
            const step = event.key === 'ArrowDown' ? 1 : -1
            setActiveIndex((current) => {
                // Nothing active yet: start at the first (down) or last (up) match.
                if (current === -1) return step === 1 ? 0 : matches.length - 1
                return (current + step + matches.length) % matches.length
            })
        } else if (event.key === 'Enter') {
            const area = activeOption ?? (matches.length === 1 ? matches[0] : undefined)
            if (open && area) {
                event.preventDefault()
                choose(area)
            }
        } else if (event.key === 'Escape') {
            if (open) {
                setOpen(false)
                setActiveIndex(-1)
            } else {
                setQuery('')
            }
        }
    }

    return (
        <div className="area-search">
            <label htmlFor={inputId} className="visually-hidden">
                Sök efter område
            </label>
            <div className="area-search__field">
                <SearchIcon className="area-search__icon" />
                <input
                    id={inputId}
                    className="area-search__input"
                    type="text"
                    role="combobox"
                    autoComplete="off"
                    spellCheck={false}
                    placeholder="Sök efter område"
                    aria-expanded={open}
                    aria-controls={listId}
                    aria-autocomplete="list"
                    aria-activedescendant={activeOptionId}
                    value={query}
                    onChange={(event) => {
                        setQuery(event.target.value)
                        setOpen(true)
                        setActiveIndex(-1)
                    }}
                    onFocus={() => setOpen(true)}
                    onBlur={() => {
                        setOpen(false)
                        setActiveIndex(-1)
                    }}
                    onKeyDown={handleKeyDown}
                />
            </div>

            {/* The list stays in the DOM so aria-controls always points at it. */}
            <ul id={listId} role="listbox" aria-label="Områden" className="area-search__list" hidden={!open || matches.length === 0}>
                {matches.map((area, index) => (
                    <li
                        key={area.id}
                        id={`${id}-${area.id}`}
                        role="option"
                        aria-selected={index === activeIndex}
                        className="area-search__option"
                        // mousedown would blur the input and close the list before the click lands.
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={() => choose(area)}
                    >
                        {area.name}
                    </li>
                ))}
            </ul>
            {open && matches.length === 0 && (
                <p className="area-search__empty" role="status">
                    Inga områden matchar ”{query.trim()}”. Kontrollera stavningen eller sök på en del av namnet.
                </p>
            )}
        </div>
    )
}

export default AreaSearch
