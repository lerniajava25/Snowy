import { useGoBack } from '../../hooks/useGoBack'
import { BackIcon, CloseIcon } from '../icons'
import './ui.css'

type PageHeaderProps = {
    title: string
    showBack?: boolean
    onBack?: () => void
    onClose?: () => void
    closeLabel?: string
}

function PageHeader({ title, showBack = true, onBack, onClose, closeLabel = 'Stäng' }: PageHeaderProps) {
    const defaultGoBack = useGoBack()
    const goBack = onBack ?? defaultGoBack

    return (
        <header className="page-header">
            {showBack && (
                <button type="button" className="icon-button page-header__back" onClick={goBack} aria-label="Tillbaka">
                    <BackIcon />
                </button>
            )}
            <h1 className="page-header__title">{title}</h1>
            {onClose && (
                <button type="button" className="icon-button page-header__close" onClick={onClose} aria-label={closeLabel}>
                    <CloseIcon />
                </button>
            )}
        </header>
    )
}

export default PageHeader
