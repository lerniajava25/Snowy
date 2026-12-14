import { useEffect, useState, type Ref } from 'react'
import { useGoBack } from '../../hooks/useGoBack'
import { BackIcon, CloseIcon } from '../icons'
import './ui.css'

// True once the page has scrolled, so the header can show its bottom edge.
function useIsScrolled() {
    const [isScrolled, setIsScrolled] = useState(() => window.scrollY > 0)

    useEffect(() => {
        const handleScroll = () => setIsScrolled(window.scrollY > 0)
        window.addEventListener('scroll', handleScroll, { passive: true })
        return () => window.removeEventListener('scroll', handleScroll)
    }, [])

    return isScrolled
}

type PageHeaderProps = {
    title: string
    showBack?: boolean
    onBack?: () => void
    onClose?: () => void
    closeLabel?: string
    // small: a quiet step text such as "Steg 2 av 4 · Väglag" instead of a large title.
    size?: 'default' | 'small'
    // Given by pages that move focus to the title, e.g. after a step change. The title then accepts focus from code.
    titleRef?: Ref<HTMLHeadingElement>
}

function PageHeader({
    title,
    showBack = true,
    onBack,
    onClose,
    closeLabel = 'Stäng',
    size = 'default',
    titleRef,
}: PageHeaderProps) {
    const defaultGoBack = useGoBack()
    const goBack = onBack ?? defaultGoBack
    const isScrolled = useIsScrolled()

    return (
        <header
            className={`page-header page-header--${size === 'small' ? 'small' : 'large'}${showBack ? '' : ' page-header--no-back'}${isScrolled ? ' page-header--scrolled' : ''}`}
        >
            {showBack && (
                <button type="button" className="icon-button close-button page-header__back" onClick={goBack} aria-label="Tillbaka">
                    <BackIcon />
                </button>
            )}
            <h1
                ref={titleRef}
                className={`page-header__title${size === 'small' ? ' page-header__title--small' : ''}`}
                tabIndex={titleRef ? -1 : undefined}
            >
                {title}
            </h1>
            {onClose && (
                <button type="button" className="icon-button close-button page-header__close" onClick={onClose} aria-label={closeLabel}>
                    <CloseIcon />
                </button>
            )}
        </header>
    )
}

export default PageHeader
