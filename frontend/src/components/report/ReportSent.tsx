import type { Ref } from 'react'
import reportSentImage from '../../assets/illustrations/report-sent.png'
import { CameraIcon } from '../icons'
import Button from '../ui/Button'

type ReportSentProps = {
    // Focused when the screen appears, so screen readers announce that the report was sent.
    headingRef?: Ref<HTMLHeadingElement>
    onHome: () => void
    onNewReport: () => void
    // Set when the report answered a measurement request: leads back to it instead of to a new report.
    onShowRequest?: () => void
}

// Shown only after the server has confirmed the report (201).
function ReportSent({ headingRef, onHome, onNewReport, onShowRequest }: ReportSentProps) {
    return (
        <section className="report-sent" aria-labelledby="report-sent-title">
            {/* Decorative: the heading says what happened. */}
            <img src={reportSentImage} alt="" className="report-sent__image" width={164} height={205} />
            {/* h1: this screen has no top bar, so its title is the page heading. */}
            <h1 ref={headingRef} id="report-sent-title" className="report-sent__title" tabIndex={-1}>
                Rapporten är skickad!
            </h1>
            <p className="report-sent__text">
                {onShowRequest
                    ? 'Tack! Förfrågan är klar och din rapport syns under Rapporter.'
                    : 'Tack! Din rapport är mottagen och syns under Rapporter.'}
            </p>
            <div className="report-actions">
                {onShowRequest ? (
                    <>
                        <Button onClick={onShowRequest}>Till förfrågan</Button>
                        <Button variant="secondary" onClick={onHome}>
                            Till kartan
                        </Button>
                    </>
                ) : (
                    <>
                        <Button onClick={onHome}>Till kartan</Button>
                        <Button variant="secondary" onClick={onNewReport}>
                            <CameraIcon />
                            Ny rapport
                        </Button>
                    </>
                )}
            </div>
        </section>
    )
}

export default ReportSent
