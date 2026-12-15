import type { MeasurementRequestResponse } from '../../types/api'
import { ClipboardIcon } from '../icons'
import { requestPlace } from '../requests/requestInfo'

// What the measurement request asks for, at the start of the report flow.
function RequestReminder({ request }: { request: MeasurementRequestResponse }) {
    const place = requestPlace(request)

    return (
        <div className="request-reminder">
            {/* The same icon as the Uppdrag tab. */}
            <ClipboardIcon />
            <div className="request-reminder__text">
                <p className="request-reminder__label">Uppdrag</p>
                <p className="request-reminder__message">{request.message}</p>
                {place && <p className="request-reminder__place">{place}</p>}
            </div>
        </div>
    )
}

export default RequestReminder
