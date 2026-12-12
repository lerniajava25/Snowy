import { useState, type ComponentProps } from 'react'
import TextField from './TextField'
import './ui.css'

type PasswordFieldProps = Omit<ComponentProps<typeof TextField>, 'type' | 'endAdornment'>

// TextField for passwords with a show/hide button. The value is never trimmed.
function PasswordField({ id, disabled, readOnly, ...props }: PasswordFieldProps) {
    const [visible, setVisible] = useState(false)

    return (
        <TextField
            {...props}
            id={id}
            type={visible ? 'text' : 'password'}
            autoCapitalize="none"
            spellCheck={false}
            disabled={disabled}
            readOnly={readOnly}
            endAdornment={
                <button
                    type="button"
                    className="icon-button password-toggle"
                    aria-label={visible ? 'Dölj lösenord' : 'Visa lösenord'}
                    aria-pressed={visible}
                    aria-controls={id}
                    disabled={disabled || readOnly}
                    onClick={() => setVisible((current) => !current)}
                >
                    <span
                        className={visible ? 'password-toggle__icon password-toggle__icon--hide' : 'password-toggle__icon'}
                        aria-hidden="true"
                    />
                </button>
            }
        />
    )
}

export default PasswordField
