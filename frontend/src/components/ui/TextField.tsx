import type { InputHTMLAttributes } from 'react'
import InlineError from './InlineError'
import './ui.css'

type TextFieldProps = InputHTMLAttributes<HTMLInputElement> & {
    id: string
    label: string
    error?: string
}

// Labelled input with its validation error shown next to the field.
function TextField({ id, label, error, ...inputProps }: TextFieldProps) {
    const errorId = `${id}-error`

    return (
        <div className="text-field">
            <label htmlFor={id} className="text-field__label">
                {label}
            </label>
            <input
                {...inputProps}
                id={id}
                className="text-field__input"
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? errorId : undefined}
            />
            {error && <InlineError id={errorId}>{error}</InlineError>}
        </div>
    )
}

export default TextField
