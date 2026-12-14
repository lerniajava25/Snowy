import type { MeasurementRequestStatus } from '../../types/api'
import { measurementRequestStatusLabels } from '../../types/labels'
import './requests.css'

function RequestStatusBadge({ status }: { status: MeasurementRequestStatus }) {
    return (
        <span className={`request-status request-status--${status.toLowerCase()}`}>
            {measurementRequestStatusLabels[status]}
        </span>
    )
}

export default RequestStatusBadge
