import type { Ref } from 'react'
import { AlertIcon } from '../icons'
import Button from './Button'
import './ui.css'

type ErrorBannerProps = {
    title?: string
    message: string
    onRetry?: () => void
    retryLabel?: string
    retrying?: boolean
    // Lets a page move focus to the message (tabIndex -1 makes it focusable from code only).
    ref?: Ref<HTMLDivElement>
}

function ErrorBanner({ title, message, onRetry, retryLabel = 'Försök igen', retrying = false, ref }: ErrorBannerProps) {
    return (
        <div ref={ref} className="error-banner" role="alert" tabIndex={-1}>
            <div className="error-banner__body">
                <AlertIcon />
                <div className="error-banner__text">
                    {title && <p className="error-banner__title">{title}</p>}
                    <p>{message}</p>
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
