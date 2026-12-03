import { AlertIcon } from '../icons'
import Button from './Button'
import './ui.css'

type ErrorBannerProps = {
    title?: string
    message: string
    onRetry?: () => void
    retryLabel?: string
    retrying?: boolean
}

function ErrorBanner({ title, message, onRetry, retryLabel = 'Försök igen', retrying = false }: ErrorBannerProps) {
    return (
        <div className="error-banner" role="alert">
            <div className="error-banner__body">
                <AlertIcon />
                <div>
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
