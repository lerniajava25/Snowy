import type { MeasurementRequestResponse } from '../../types/api'
import { requestPlace } from '../requests/requestInfo'

// What the measurement request asks for, at the start of the report flow.
function RequestReminder({ request }: { request: MeasurementRequestResponse }) {
    const place = requestPlace(request)

    return (
        <div className="request-reminder">
            <p className="request-reminder__label">Uppdrag</p>
            <p className="request-reminder__message">{request.message}</p>
            {place && <p className="request-reminder__place">{place}</p>}
        </div>
    )
}

export default RequestReminder
