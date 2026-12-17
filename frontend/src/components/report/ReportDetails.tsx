import { useEffect, useState } from 'react'
import { revokeObjectUrl } from '../../services/api'
import { getErrorMessage } from '../../services/errorMessages'
import { getReport, getReportImage } from '../../services/reports'
import type { Id, ReportResponse } from '../../types/api'
import { formatDateTime, formatSnowDepth } from '../../utils/format'
import { findArea } from '../map/geo'
import ErrorBanner from '../ui/ErrorBanner'
import { confirmedSurfaceLabel } from './types'
import './ReportDayList.css'
import './ReportDetails.css'

function ReportDetails({ reportId }: { reportId: Id }) {
    const [report, setReport] = useState<ReportResponse | null>(null)
    const [error, setError] = useState<string | null>(null)
    const [attempt, setAttempt] = useState(0)

    useEffect(() => {
        const request = new AbortController()
        getReport(reportId, request.signal)
            .then((response) => {
                if (!request.signal.aborted) setReport(response)
            })
            .catch((cause: unknown) => {
                if (!request.signal.aborted) setError(getErrorMessage(cause))
            })
        return () => request.abort()
    }, [reportId, attempt])

    function retry() {
        setError(null)
        setAttempt(attempt + 1)
    }

    if (error) return <ErrorBanner message={error} onRetry={retry} />
    if (!report) return <ReportSkeleton label="Hämtar rapporten" />

    const area = findArea(report)
    return (
        <div className="report-detail">
            <dl className="report-detail__fields">
                <dt>Plats</dt>
                <dd>{area?.name ?? `${report.latitude.toFixed(5)}, ${report.longitude.toFixed(5)}`}</dd>
                <dt>Rapporterad</dt>
                <dd><time dateTime={report.createdAt}>{formatDateTime(report.createdAt)}</time></dd>
                <dt>Uppmätt snödjup</dt>
                <dd>{formatSnowDepth(report.snowDepthCm)}</dd>
                <dt>Väglag</dt>
                <dd>{confirmedSurfaceLabel(report) ?? 'Ej bekräftat'}</dd>
            </dl>
            {report.description && (
                <section>
                    <h2>Beskrivning</h2>
                    <p className="report-detail__description">{report.description}</p>
                </section>
            )}
            <section>
                <h2>Bild från rapporten</h2>
                <ReportImage reportId={report.id} />
            </section>
        </div>
    )
}

function ReportImage({ reportId }: { reportId: Id }) {
    const [image, setImage] = useState<string | null>(null)
    const [error, setError] = useState<string | null>(null)
    const [attempt, setAttempt] = useState(0)

    useEffect(() => {
        const request = new AbortController()
        let objectUrl: string | null = null
        getReportImage(reportId, request.signal)
            .then((url) => {
                if (request.signal.aborted) {
                    revokeObjectUrl(url)
                    return
                }
                objectUrl = url
                setImage(url)
            })
            .catch((cause: unknown) => {
                if (!request.signal.aborted) setError(getErrorMessage(cause))
            })
        return () => {
            request.abort()
            if (objectUrl) revokeObjectUrl(objectUrl)
        }
    }, [reportId, attempt])

    function retry() {
        setImage(null)
        setError(null)
        setAttempt(attempt + 1)
    }

    if (error) return <ErrorBanner title="Bilden kunde inte visas" message={error} onRetry={retry} />
    if (!image) return <ReportSkeleton label="Hämtar bilden" />

    return (
        <img className="report-detail__image" src={image} alt="Foto från rapporten"
            onError={() => setError('Försök hämta bilden igen.')} />
    )
}

function ReportSkeleton({ label }: { label: string }) {
    return (
        <div role="status">
            <span className="visually-hidden">{label}</span>
            <span className="skeleton-line report-detail__skeleton" aria-hidden="true" />
        </div>
    )
}

export default ReportDetails
