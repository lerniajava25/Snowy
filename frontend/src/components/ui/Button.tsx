import type { ButtonHTMLAttributes } from 'react'
import Spinner from './Spinner'
import './ui.css'

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
    variant?: 'primary' | 'secondary' | 'danger'
    loading?: boolean
}

function Button({
    variant = 'primary',
    loading = false,
    disabled,
    type = 'button',
    className,
    children,
    ...props
}: ButtonProps) {
    const classes = ['button', `button--${variant}`, className].filter(Boolean).join(' ')

    return (
        <button
            {...props}
            type={type}
            className={classes}
            disabled={disabled || loading}
            aria-busy={loading || undefined}
        >
            {loading && <Spinner decorative />}
            {children}
        </button>
    )
}

export default Button
