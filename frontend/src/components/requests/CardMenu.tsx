import { useEffect, useId, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { MoreIcon } from '../icons'

type CardMenuProps = {
    requestId: number
    // Read with the button's name, so several menus on the board can be told apart.
    describedBy: string
    disabled: boolean
    onCancelRequest: () => void
}

// "⋯" on a card: a plain show/hide list of buttons. Escape, a tap outside or tabbing out closes it.
function CardMenu({ requestId, describedBy, disabled, onCancelRequest }: CardMenuProps) {
    const [open, setOpen] = useState(false)
    const listId = useId()
    const rootRef = useRef<HTMLDivElement>(null)
    const toggleRef = useRef<HTMLButtonElement>(null)

    useEffect(() => {
        if (!open) return
        const closeOutside = (event: PointerEvent) => {
            if (!rootRef.current?.contains(event.target as Node)) setOpen(false)
        }
        document.addEventListener('pointerdown', closeOutside)
        return () => document.removeEventListener('pointerdown', closeOutside)
    }, [open])

    return (
        <div
            ref={rootRef}
            className="card-menu"
            onKeyDown={(event) => {
                if (event.key !== 'Escape' || !open) return
                setOpen(false)
                toggleRef.current?.focus()
            }}
            onBlur={(event) => {
                if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false)
            }}
        >
            <button
                ref={toggleRef}
                type="button"
                className="card-menu__toggle"
                data-card-menu={requestId}
                aria-label="Fler val"
                aria-describedby={describedBy}
                aria-expanded={open}
                aria-controls={open ? listId : undefined}
                disabled={disabled}
                onClick={() => setOpen((current) => !current)}
            >
                <MoreIcon />
            </button>
            {open && (
                <ul id={listId} className="card-menu__list">
                    <li>
                        <Link to={`/forfragningar/${requestId}`} className="card-menu__item">
                            Visa detaljer
                        </Link>
                    </li>
                    <li>
                        <button
                            type="button"
                            className="card-menu__item card-menu__item--danger"
                            onClick={() => {
                                setOpen(false)
                                onCancelRequest()
                            }}
                        >
                            Avbryt förfrågan
                        </button>
                    </li>
                </ul>
            )}
        </div>
    )
}

export default CardMenu
