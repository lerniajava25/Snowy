import type { ReactNode, Ref, SelectHTMLAttributes } from 'react'
import { AlertIcon } from '../icons'
import './ui.css'

type SelectFieldProps = SelectHTMLAttributes<HTMLSelectElement> & {
    id: string
    label: string
    error?: string
    children: ReactNode
    ref?: Ref<HTMLSelectElement>
}

// Labelled native select (keyboard and screen-reader support for free), styled like TextField.
function SelectField({ id, label, error, children, ref, ...selectProps }: SelectFieldProps) {
    const errorId = `${id}-error`

    return (
        <div className="text-field">
            <label htmlFor={id} className="text-field__label">
                {label}
            </label>
            <div className="select-field__control">
                <select
                    {...selectProps}
                    ref={ref}
                    id={id}
                    className="text-field__input select-field__input"
                    aria-invalid={error ? true : undefined}
                    aria-describedby={error ? errorId : undefined}
                >
                    {children}
                </select>
            </div>
            {error && (
                <p id={errorId} className="text-field__error">
                    <AlertIcon />
                    <span>{error}</span>
                </p>
            )}
        </div>
    )
}

export default SelectField
