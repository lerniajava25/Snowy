import type { ReactNode } from 'react'
import { AlertIcon } from '../icons'
import './ui.css'

type InlineErrorProps = {
    // Reference this id from the field with aria-describedby and set aria-invalid on it.
    id: string
    children: ReactNode
}

function InlineError({ id, children }: InlineErrorProps) {
    return (
        <p id={id} className="inline-error">
            <AlertIcon />
            <span>{children}</span>
        </p>
    )
}

export default InlineError
