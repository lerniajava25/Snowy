import reportSentImage from '../../assets/illustrations/report-sent.png'
import { CameraIcon } from '../icons'
import Button from '../ui/Button'

type ReportSentProps = {
    onHome: () => void
    onNewReport: () => void
}

// Shown only after the server has confirmed the report (201).
function ReportSent({ onHome, onNewReport }: ReportSentProps) {
    return (
        <section className="report-sent" aria-labelledby="report-sent-title">
            {/* Decorative: the heading says what happened. */}
            <img src={reportSentImage} alt="" className="report-sent__image" width={164} height={205} />
            {/* h1: this screen has no top bar, so its title is the page heading. */}
            <h1 id="report-sent-title" className="report-sent__title">
                Rapporten är skickad!
            </h1>
            <p className="report-sent__text">
                Tack! Din rapport är mottagen och syns under Rapporter.
            </p>
            <div className="report-actions">
                <Button onClick={onHome}>Till kartan</Button>
                <Button variant="secondary" onClick={onNewReport}>
                    <CameraIcon />
                    Ny rapport
                </Button>
            </div>
        </section>
    )
}

export default ReportSent
