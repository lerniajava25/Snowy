import type { Ref } from 'react'
import { codePointLength } from '../../utils/text'
import InlineError from '../ui/InlineError'

type CommentFieldProps = {
    label: string
    comment: string
    // Characters left for the comment; an "Annat" description shares the 1000 characters.
    limit: number
    error: string | null
    disabled: boolean
    onChange: (comment: string) => void
    inputRef?: Ref<HTMLTextAreaElement>
}

// The voluntary comment, in the report flow and when a sent report is edited. No maxLength: it counts an emoji as
// two characters and the backend as one. The counter shows the limit and the pages check it before sending.
function CommentField({ label, comment, limit, error, disabled, onChange, inputRef }: CommentFieldProps) {
    return (
        <div className="text-field summary-comment-field">
            <label htmlFor="summary-comment" className="summary-comment__title">
                {label}
            </label>
            <p id="summary-comment-hint" className="report-card__text">
                Kommentaren är frivillig men den kan hjälpa oss att få en klarare bild av mätningen.
            </p>
            <textarea
                ref={inputRef}
                id="summary-comment"
                className="text-field__input summary-comment"
                rows={1}
                placeholder="T.ex. snödrev vid bron"
                value={comment}
                disabled={disabled}
                onChange={(event) => onChange(event.target.value)}
                aria-invalid={error ? true : undefined}
                aria-describedby={
                    error
                        ? 'summary-comment-hint summary-comment-count summary-comment-error'
                        : 'summary-comment-hint summary-comment-count'
                }
            />
            <p id="summary-comment-count" className="summary-comment__count">
                {codePointLength(comment)} / {limit} tecken
            </p>
            {error && <InlineError id="summary-comment-error">{error}</InlineError>}
        </div>
    )
}

export default CommentField
