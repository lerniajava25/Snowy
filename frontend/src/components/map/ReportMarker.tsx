import { useMemo } from 'react'
import { Marker, Popup } from 'react-leaflet'
import type { ReportResponse } from '../../types/api'
import { formatRecentTime, formatSnowDepth } from '../../utils/format'
import { confirmedSurfaceLabel } from '../report/types'
import { reportPinIcon } from './mapSetup'

// Popups pan clear of the search field and the legend at the top of the map.
const POPUP_PADDING_TOP_LEFT: [number, number] = [16, 130]

// Shows the user-confirmed surface only; the AI suggestion is never presented as confirmed.
function ReportMarker({ report }: { report: ReportResponse }) {
    const snowDepth = formatSnowDepth(report.snowDepthCm)
    const icon = useMemo(
        () => reportPinIcon(`Mätning: ${snowDepth} snö, ${formatRecentTime(report.createdAt)}`),
        [snowDepth, report.createdAt],
    )

    return (
        <Marker position={[report.latitude, report.longitude]} icon={icon}>
            <Popup autoPanPaddingTopLeft={POPUP_PADDING_TOP_LEFT}>
                {/* Compact, so it fits in the visible map between the search field and the bottom sheet. */}
                <p className="map-popup__title">Mätning</p>
                <p>
                    {confirmedSurfaceLabel(report) ?? 'Underlag ej bekräftat'} · {snowDepth}
                </p>
                <p className="map-popup__meta">
                    Mätt <time dateTime={report.createdAt}>{formatRecentTime(report.createdAt)}</time>
                </p>
            </Popup>
        </Marker>
    )
}

export default ReportMarker
