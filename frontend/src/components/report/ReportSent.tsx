import type { Ref } from 'react'
import reportSentImage from '../../assets/illustrations/report-sent.png'
import type { ReportResponse, SurfaceType } from '../../types/api'
import { surfaceChoiceLabels } from '../../types/labels'
import { formatDayTime, formatSnowDepth } from '../../utils/format'
import { CameraIcon, CheckIcon } from '../icons'
import Button from '../ui/Button'
import ReportThumbnail from './ReportThumbnail'
import { reportTitle } from './reportTitle'

type ReportSentProps = {
    // Focused when the screen appears, so screen readers announce that the report was sent.
    headingRef?: Ref<HTMLHeadingElement>
    onHome: () => void
    onNewReport: () => void
}

// Shown only after the server has confirmed the report (201).
function ReportSent({ headingRef, onHome, onNewReport }: ReportSentProps) {
    return (
        <section className="report-sent" aria-labelledby="report-sent-title">
            {/* Decorative: the heading says what happened. */}
            <img src={reportSentImage} alt="" className="report-sent__image" width={164} height={205} />
            {/* h1: this screen has no top bar, so its title is the page heading. */}
            <h1 ref={headingRef} id="report-sent-title" className="report-sent__title" tabIndex={-1}>
                Mätningen är skickad!
            </h1>
            <p className="report-sent__text">Tack! Din mätning är mottagen och syns under Klara i Uppdrag.</p>
            <div className="report-actions">
                <Button onClick={onHome}>Till kartan</Button>
                <Button variant="secondary" onClick={onNewReport}>
                    <CameraIcon />
                    Ny mätning
                </Button>
            </div>
        </section>
    )
}

type RequestSentProps = {
    headingRef?: Ref<HTMLHeadingElement>
    report: ReportResponse
    // The surface the user confirmed; the report was read before that.
    surface: SurfaceType
    onNextRequest: () => void
    onHome: () => void
}

// The same screen when the report answered a measurement request: leads on to the next one.
export function RequestSent({ headingRef, report, surface, onNextRequest, onHome }: RequestSentProps) {
    const details = [
        `${formatSnowDepth(report.snowDepthCm)} snö`,
        surfaceChoiceLabels[surface],
        formatDayTime(report.createdAt).toLowerCase(),
    ]

    return (
        <section className="report-sent" aria-labelledby="report-sent-title">
            <span className="report-sent__check" aria-hidden="true">
                <CheckIcon />
            </span>
            <h1 ref={headingRef} id="report-sent-title" className="report-sent__title" tabIndex={-1}>
                Mätningen är skickad
            </h1>
            <p className="report-sent__text">
                Uppdraget är klart och flyttat till Klara. Arbetsledningen ser din mätning direkt.
            </p>
            <div className="measurement-summary">
                <ReportThumbnail reportId={report.id} />
                <div className="measurement-summary__text">
                    <p className="measurement-summary__title">{reportTitle(report)}</p>
                    <p className="measurement-summary__details">{details.join(' · ')}</p>
                </div>
            </div>
            <div className="report-actions">
                <Button onClick={onNextRequest}>Nästa uppdrag</Button>
                <Button variant="secondary" onClick={onHome}>
                    Till kartan
                </Button>
            </div>
        </section>
    )
}

export default ReportSent
