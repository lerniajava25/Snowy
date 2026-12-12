import type { ReactNode } from 'react'
import { CheckIcon, InfoIcon } from '../icons'
import './ui.css'

type NoticeProps = {
    children: ReactNode
    // success: something the user just did worked. info: a neutral explanation.
    variant?: 'success' | 'info'
}

// Inline confirmation or information message (no toast library). Announced politely by screen readers.
function Notice({ children, variant = 'success' }: NoticeProps) {
    const Icon = variant === 'success' ? CheckIcon : InfoIcon
    return (
        <div className="notice" role="status">
            <Icon />
            <p>{children}</p>
        </div>
    )
}

export default Notice
