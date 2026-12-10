import type { ButtonHTMLAttributes, Ref } from 'react'
import Spinner from './Spinner'
import './ui.css'

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
    variant?: 'primary' | 'secondary' | 'danger' | 'danger-outline'
    loading?: boolean
    // Lets a page return focus to the button, e.g. after a dialog is cancelled.
    ref?: Ref<HTMLButtonElement>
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
