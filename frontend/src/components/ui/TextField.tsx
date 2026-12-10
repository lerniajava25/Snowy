import type { InputHTMLAttributes, ReactNode, Ref } from 'react'
import { AlertIcon } from '../icons'
import './ui.css'

type TextFieldProps = InputHTMLAttributes<HTMLInputElement> & {
    id: string
    label: string
    error?: string
    // A control inside the field after the text, such as a show-password button.
    endAdornment?: ReactNode
    ref?: Ref<HTMLInputElement>
}

// Labelled input with its validation error shown next to the field.
function TextField({ id, label, error, endAdornment, ref, 'aria-describedby': describedBy, ...inputProps }: TextFieldProps) {
    const errorId = `${id}-error`
    // Keeps a caller's description (e.g. help text under the field) and adds the error.
    const describedByIds = [describedBy, error ? errorId : null].filter(Boolean).join(' ') || undefined

    return (
        <div className="text-field">
            <label htmlFor={id} className="text-field__label">
                {label}
            </label>
            <div className="text-field__control">
                <input
                    {...inputProps}
                    ref={ref}
                    id={id}
                    className={endAdornment ? 'text-field__input text-field__input--with-end' : 'text-field__input'}
                    aria-invalid={error ? true : undefined}
                    aria-describedby={describedByIds}
                />
                {endAdornment && <div className="text-field__end">{endAdornment}</div>}
            </div>
            {/* Icon and text, so the error never relies on colour alone. */}
            {error && (
                <p id={errorId} className="text-field__error">
                    <AlertIcon />
                    <span>{error}</span>
                </p>
            )}
        </div>
    )
}

export default TextField
