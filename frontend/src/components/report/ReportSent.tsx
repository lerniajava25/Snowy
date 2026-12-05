import { CheckIcon } from '../icons'
import Button from '../ui/Button'

type ReportSentProps = {
    onHome: () => void
    onNewReport: () => void
}

// Shown only after the server has confirmed the report (201).
function ReportSent({ onHome, onNewReport }: ReportSentProps) {
    return (
        <section className="report-sent" aria-labelledby="report-sent-title">
            <span className="report-sent__icon" aria-hidden="true">
                <CheckIcon />
            </span>
            <h2 id="report-sent-title" className="report-sent__title">
                Mätningen är skickad!
            </h2>
            <p className="report-sent__text">
                Tack! AI analyserar nu vägbanan på bilden. Analysen är ett förslag som du får bekräfta eller ändra
                senare.
            </p>
            <div className="report-actions">
                <Button onClick={onHome}>Fortsätt till startsidan</Button>
                <Button variant="secondary" onClick={onNewReport}>
                    Ny mätning
                </Button>
            </div>
        </section>
    )
}

export default ReportSent
