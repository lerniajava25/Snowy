import type { ComponentType, Ref } from 'react'
import { AlertIcon } from '../icons'
import Button from './Button'
import './ui.css'

type ErrorBannerBaseProps = {
    message: string
    onRetry?: () => void
    retryLabel?: string
    retrying?: boolean
    // 'status' for persistent notices that remount often, so screen readers don't re-announce them.
    role?: 'alert' | 'status'
    // Lets a page move focus to the message (tabIndex -1 makes it focusable from code only).
    ref?: Ref<HTMLDivElement>
    // Defaults to the round alert icon; forms in the Figma admin flow use a warning triangle.
    icon?: ComponentType
}

// Compact is one row: title and retry button only (the message is kept for screen readers),
// so it requires a title.
type ErrorBannerProps = ErrorBannerBaseProps &
    ({ compact?: false; title?: string } | { compact: true; title: string })

function ErrorBanner({
    title,
    message,
    onRetry,
    retryLabel = 'Försök igen',
    retrying = false,
    role = 'alert',
    compact = false,
    ref,
    icon: Icon = AlertIcon,
}: ErrorBannerProps) {
    return (
        <div ref={ref} className={`error-banner${compact ? ' error-banner--compact' : ''}`} role={role} tabIndex={-1}>
            <div className="error-banner__body">
                <Icon />
                <div className="error-banner__text">
                    {title && <p className="error-banner__title">{title}</p>}
                    <p className={compact ? 'visually-hidden' : undefined}>{message}</p>
                </div>
            </div>
            {onRetry && (
                <Button variant="secondary" onClick={onRetry} loading={retrying}>
                    {retryLabel}
                </Button>
            )}
        </div>
    )
}

export default ErrorBanner
