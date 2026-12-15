import { useEffect, useRef, useState } from 'react'
import type { useReportImage } from '../../hooks/useReportImage'
import { ApiError } from '../../services/api'
import { getErrorMessage } from '../../services/errorMessages'
import { confirmReportSurface, getReport, updateReport } from '../../services/reports'
import type { ReportResponse } from '../../types/api'
import { surfaceTypeLabels } from '../../types/labels'
import { parseSnowDepthCm } from '../../utils/snowDepth'
import { codePointLength } from '../../utils/text'
import { MapPinIcon } from '../icons'
import Button from '../ui/Button'
import ErrorBanner from '../ui/ErrorBanner'
import InlineError from '../ui/InlineError'
import CommentField from './CommentField'
import DepthField from './DepthField'
import LocationMap from './LocationMap'
import { COMMENT_REJECTED, commentTooLong, DEPTH_REJECTED, POSITION_REJECTED, SURFACE_OTHER_REQUIRED } from './messages'
import {
    draftChanges,
    draftDescription,
    draftOtherPrefix,
    isDepthChanged,
    rebaseDraft,
    toDraft,
    type ReportDraft,
} from './reportDraft'
import ReportHeading from './ReportHeading'
import { reportTitle } from './reportTitle'
import SurfaceField from './SurfaceField'
import { SummaryRow } from './SummaryRow'
import { commentLimitWith, MAX_COMMENT_LENGTH } from './types'

const CONFLICT = 'Mätningen har ändrats av någon annan. Vi har laddat om den.'
const DEPTH_HINT_ID = 'report-depth-hint'

type FieldErrors = { position?: string; surfaceOther?: string; depth?: string; comment?: string }
type SaveError = { title: string; message: string }

function commentLengthError(draft: ReportDraft): string | undefined {
    return codePointLength(draftDescription(draft)) > MAX_COMMENT_LENGTH
        ? commentTooLong(commentLimitWith(draftOtherPrefix(draft)))
        : undefined
}

type ReportEditFormProps = {
    // The latest saved report. Everything that differs from it is saved.
    report: ReportResponse
    // Shown above the fields. It is replaced on its own page, see ReplaceImageForm.
    image: ReturnType<typeof useReportImage>
    // Every answer from the server, also when only a part was saved.
    onReportChange: (report: ReportResponse) => void
    onSaved: () => void
    // The report was changed by someone else and nothing of the user's own is left to save.
    onReloaded: (message: string) => void
    onUnavailable: () => void
    onCancel: () => void
}

// "plats", "snödjup", "kommentar" -> "Plats, snödjup och kommentar sparades."
function savedText(names: string[]): string {
    if (names.length === 0) return ''
    const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} och ${names[names.length - 1]}`
    return `${list[0].toUpperCase()}${list.slice(1)} sparades.`
}

function surfaceHint(report: ReportResponse): string {
    if (report.surfaceType === null) return 'Väglaget är inte bekräftat än.'
    // Values the flow does not offer have no option to select.
    if (report.surfaceType === 'WET_ASPHALT' || report.surfaceType === 'DRY_ASPHALT') {
        return `Nu: ${surfaceTypeLabels[report.surfaceType]}. Välj ett väglag om det ska ändras.`
    }
    return 'Välj en av de färdiga väglagen eller ange ett eget om det inte finns.'
}

// The author corrects a sent report. Position, depth and comment are one request and the surface another, so
// one can be saved without the other; the form then says which and keeps the rest.
function ReportEditForm({
    report,
    image,
    onReportChange,
    onSaved,
    onReloaded,
    onUnavailable,
    onCancel,
}: ReportEditFormProps) {
    const [draft, setDraft] = useState<ReportDraft>(() => toDraft(report))
    // The fields as last saved or loaded, to tell what the user has edited. Not the same as toDraft(report) when
    // an "Annat" text is saved but its surface is not: the report's whole description then looks like a comment.
    const [base, setBase] = useState(draft)
    const [editingPosition, setEditingPosition] = useState(false)
    const [depthTouched, setDepthTouched] = useState(false)
    const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})
    const [saveError, setSaveError] = useState<SaveError | null>(null)
    const [saving, setSaving] = useState(false)

    const bannerRef = useRef<HTMLDivElement>(null)
    const positionRef = useRef<HTMLDivElement>(null)
    const surfaceOtherRef = useRef<HTMLInputElement>(null)
    const depthRef = useRef<HTMLInputElement>(null)
    const commentRef = useRef<HTMLTextAreaElement>(null)

    useEffect(() => {
        if (saveError) bannerRef.current?.focus()
    }, [saveError])

    const saved = toDraft(report)
    const changes = draftChanges(draft, report)
    const depth = parseSnowDepthCm(draft.depthText)
    const depthChanged = isDepthChanged(draft, report)
    const depthError = fieldErrors.depth ?? (depthTouched && depthChanged && !depth.valid ? depth.error : null)
    const commentLimit = commentLimitWith(draftOtherPrefix(draft))
    const place = reportTitle(draft.position)

    function change(part: Partial<ReportDraft>, field: keyof FieldErrors) {
        setDraft((current) => ({ ...current, ...part }))
        setFieldErrors((current) => ({ ...current, [field]: undefined }))
        setSaveError(null)
    }

    // "Annat" and its text share the description with the comment, so they can make a too long comment fit.
    function changeSurface(part: Partial<ReportDraft>) {
        change(part, 'surfaceOther')
        setFieldErrors((current) => ({
            ...current,
            comment: current.comment && commentLengthError({ ...draft, ...part }),
        }))
    }

    // Shows the errors next to their fields and moves focus to the first one. Returns true when there are none.
    function showFieldErrors(errors: FieldErrors): boolean {
        setFieldErrors(errors)
        const first = errors.position
            ? positionRef
            : errors.surfaceOther
              ? surfaceOtherRef
              : errors.depth
                ? depthRef
                : errors.comment
                  ? commentRef
                  : null
        // After the error has rendered, so screen readers read it with the field.
        if (first) requestAnimationFrame(() => first.current?.focus())
        return first === null
    }

    function validate(): boolean {
        const errors: FieldErrors = {}
        // An untouched "Okänt" without a description is left alone.
        if (draft.surface === 'UNKNOWN' && !draft.other.trim() && (changes.surface !== null || saved.other)) {
            errors.surfaceOther = SURFACE_OTHER_REQUIRED
        }
        if (depthChanged && !depth.valid) errors.depth = depth.error
        if (changes.patch.description) errors.comment = commentLengthError(draft)
        return showFieldErrors(errors)
    }

    async function save() {
        if (saving) return
        setSaveError(null)
        if (!changes.changed || !validate()) return
        setSaving(true)
        setEditingPosition(false)

        let current = report
        let currentBase = base
        const savedNames: string[] = []
        try {
            if (Object.keys(changes.patch).length > 0) {
                current = await updateReport(report.id, { version: current.version, ...changes.patch })
                if (changes.patch.latitude !== undefined) savedNames.push('plats')
                if (changes.patch.snowDepthCm !== undefined) savedNames.push('snödjup')
                if (draftOtherPrefix(draft) && draft.other !== base.other) savedNames.push('beskrivning av väglaget')
                if (draft.comment !== base.comment) savedNames.push('kommentar')
                onReportChange(current)
                currentBase = { ...toDraft(current), other: draft.other, comment: draft.comment }
                setBase(currentBase)
            }
            if (changes.surface) {
                current = await confirmReportSurface(report.id, {
                    version: current.version,
                    surfaceType: changes.surface,
                })
                onReportChange(current)
            }
            onSaved()
        } catch (error) {
            await handleError(error, current, currentBase, savedNames)
        } finally {
            setSaving(false)
        }
    }

    // current and currentBase are what the failed request was based on. What the user entered is always kept.
    async function handleError(
        error: unknown,
        current: ReportResponse,
        currentBase: ReportDraft,
        savedNames: string[],
    ) {
        const status = error instanceof ApiError ? error.status : null
        // 401: the session has ended and RequireAuth shows the login page.
        if (status === 401) return
        if (status === 404) return onUnavailable()

        const partlySaved = current !== report
        const title = partlySaved ? 'Väglaget sparades inte' : 'Ändringarna sparades inte'
        const showError = (text: string, errorTitle = title) =>
            setSaveError({ title: errorTitle, message: [savedText(savedNames), text].filter(Boolean).join(' ') })

        if (status === 409) {
            try {
                const latest = await getReport(report.id)
                const rebased = rebaseDraft(draft, currentBase, latest)
                onReportChange(latest)
                setDraft(rebased.draft)
                setBase(rebased.base)
                if (draftChanges(rebased.draft, latest).changed) {
                    showError(`${CONFLICT} Dina ändringar är kvar. Kontrollera dem och spara igen.`)
                } else {
                    onReloaded(CONFLICT)
                }
            } catch (reloadError) {
                if (reloadError instanceof ApiError && reloadError.status === 401) return
                if (reloadError instanceof ApiError && reloadError.status === 404) return onUnavailable()
                // Saving again gives the same conflict and a new try to reload; nothing is overwritten.
                showError('Mätningen har ändrats av någon annan, men den kunde inte laddas om. Försök igen.')
            }
            return
        }

        if (error instanceof ApiError && error.code === 'VALIDATION_FAILED') {
            const has = (name: string) => error.fieldErrors.some((fieldError) => fieldError.field === name)
            const rejected = showFieldErrors({
                position: has('latitude') || has('longitude') ? POSITION_REJECTED : undefined,
                depth: has('snowDepthCm') ? DEPTH_REJECTED : undefined,
                comment: has('description') ? COMMENT_REJECTED : undefined,
            })
            if (!rejected) return
        }

        // Without a readable answer the change may have been saved anyway. The next try then gives a conflict,
        // which reloads the report.
        const uncertain = !(error instanceof ApiError) || (error.status >= 200 && error.status < 300)
        showError(
            getErrorMessage(error) ?? 'Något gick fel. Försök igen.',
            uncertain ? `Vi vet inte om ${partlySaved ? 'väglaget' : 'ändringarna'} sparades` : title,
        )
    }

    return (
        <form
            className="report-edit"
            noValidate
            onSubmit={(event) => {
                event.preventDefault()
                void save()
            }}
        >
            {saveError && (
                <ErrorBanner
                    ref={bannerRef}
                    title={saveError.title}
                    message={saveError.message}
                    onRetry={() => void save()}
                    retryLabel="Spara igen"
                    retrying={saving}
                />
            )}

            <section className="summary-card" aria-label="Bild och plats">
                <ReportHeading image={image} position={draft.position} createdAt={report.createdAt} />
                <SummaryRow
                    icon={<MapPinIcon />}
                    value="Ändra plats"
                    actionLabel={`Ändra plats, nu ${place}`}
                    disabled={saving}
                    expanded={editingPosition}
                    onClick={() => setEditingPosition(!editingPosition)}
                />
                <div ref={positionRef} className="summary-card__panel" tabIndex={-1}>
                    <LocationMap
                        position={draft.position}
                        editing={editingPosition}
                        onChange={(position) => change({ position }, 'position')}
                    />
                    {editingPosition && (
                        <>
                            <p className="report-card__text">
                                Dra nålen eller tryck på kartan där mätningen gjordes. Du kan också flytta kartan så att
                                ringen hamnar rätt och välja Flytta nålen till ringen.
                            </p>
                            <Button variant="secondary" onClick={() => setEditingPosition(false)}>
                                Klar
                            </Button>
                        </>
                    )}
                    {fieldErrors.position && (
                        <InlineError id="report-position-error">{fieldErrors.position}</InlineError>
                    )}
                </div>
            </section>

            <SurfaceField
                legend="Väglag"
                hint={surfaceHint(report)}
                surface={draft.surface}
                other={draft.other}
                error={null}
                otherError={fieldErrors.surfaceOther ?? null}
                disabled={saving}
                onChange={(surface) => changeSurface({ surface })}
                onOtherChange={(other) => changeSurface({ other })}
                otherRef={surfaceOtherRef}
            />

            <div className="report-edit__depth">
                <DepthField
                    depthText={draft.depthText}
                    error={depthError}
                    hintId={DEPTH_HINT_ID}
                    decimalCm={depthChanged ? undefined : report.snowDepthCm}
                    disabled={saving}
                    onChange={(depthText) => {
                        change({ depthText }, 'depth')
                        setDepthTouched(true)
                    }}
                    onBlur={() => setDepthTouched(true)}
                    inputRef={depthRef}
                />
                <p id={DEPTH_HINT_ID} className="report-card__text">
                    Ange snödjupet i hela centimeter.
                </p>
            </div>

            <CommentField
                label="Kommentar"
                comment={draft.comment}
                limit={commentLimit}
                error={fieldErrors.comment ?? null}
                disabled={saving}
                onChange={(comment) => change({ comment }, 'comment')}
                inputRef={commentRef}
            />

            <div className="report-actions">
                <Button type="submit" loading={saving} disabled={!changes.changed}>
                    Spara
                </Button>
                <Button variant="secondary" onClick={onCancel} disabled={saving}>
                    Avbryt
                </Button>
            </div>
        </form>
    )
}

export default ReportEditForm
