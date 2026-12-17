import './ui.css'

type AvatarLoadErrorProps = {
    message?: string
    retrying: boolean
    onRetry: () => void
}

// A quiet line with a retry. The initials are shown instead of the picture, so the page still works.
function AvatarLoadError({ message = 'Profilbilden kunde inte hämtas.', retrying, onRetry }: AvatarLoadErrorProps) {
    return (
        <p className="avatar-load-error" role="status">
            {message}{' '}
            <button type="button" disabled={retrying} onClick={onRetry}>
                {retrying ? 'Hämtar…' : 'Försök igen'}
            </button>
        </p>
    )
}

export default AvatarLoadError
