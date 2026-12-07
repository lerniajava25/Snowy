import './ui.css'

type SpinnerProps = {
    size?: 'md' | 'lg'
    label?: string
    // Decorative spinners (e.g. inside a busy button) are hidden from screen readers.
    decorative?: boolean
}

function Spinner({ size = 'md', label = 'Laddar…', decorative = false }: SpinnerProps) {
    const className = `spinner${size === 'lg' ? ' spinner--lg' : ''}`

    if (decorative) {
        return <span className={className} aria-hidden="true" />
    }

    return (
        <span role="status">
            <span className={className} aria-hidden="true" />
            <span className="visually-hidden">{label}</span>
        </span>
    )
}

export default Spinner
