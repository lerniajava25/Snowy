import { ApiError } from '../../services/api'
import { completeMeasurementRequest, getMeasurementRequest } from '../../services/measurementRequests'
import { createReport, getReport } from '../../services/reports'
import type { CreateReportRequest, Id, MeasurementRequestResponse, ReportResponse, UpdateReportRequest, Version } from '../../types/api'

type Corrections = Omit<UpdateReportRequest, 'version'>

// A saved report. Normally only its surface is missing. When an earlier try turned out to be the one that was
// saved, corrections and image are what the user changed after it.
export type CreatedReport = { id: Id; version: Version; corrections: Corrections; image: File | null }

export function hasCorrections({ corrections, image }: CreatedReport): boolean {
    return Object.keys(corrections).length > 0 || image !== null
}

// The fields that differ from the saved report.
export function remainingCorrections(wanted: Corrections, saved: ReportResponse): Corrections {
    return Object.fromEntries(
        Object.entries(wanted).filter(([field, value]) => saved[field as keyof Corrections] !== value),
    )
}

// The server failed or a gateway gave up, which does not say whether the write was committed. 503 is not here:
// the contract uses it when the request was never handled.
const UNCERTAIN_SERVER_STATUSES = [500, 502, 504]

// The write may have been saved: no answer, one that could not be read, or a server error that does not say.
// Sending it again could then create a second one.
export function isUncertain(error: unknown): boolean {
    if (!(error instanceof ApiError)) return true
    return (error.status >= 200 && error.status < 300) || UNCERTAIN_SERVER_STATUSES.includes(error.status)
}

// Creates the report, or completes the measurement request it answers, which also creates it. uncertainImages are
// the images of earlier tries to complete the request whose answer never arrived.
export async function saveReport(
    report: CreateReportRequest,
    image: File,
    measurementRequest: MeasurementRequestResponse | undefined,
    uncertainImages: File[],
): Promise<CreatedReport> {
    const asSent = ({ id, version }: ReportResponse): CreatedReport => ({ id, version, corrections: {}, image: null })
    if (!measurementRequest) return asSent(await createReport(report, image))
    try {
        return asSent((await completeMeasurementRequest(measurementRequest.id, report, image)).report)
    } catch (error) {
        const isConflict = error instanceof ApiError && error.status === 409
        if (!isConflict || uncertainImages.length === 0) throw error
        // Only the assigned user can complete a request, so if it is completed after a lost answer, that
        // was the user's own previous try: go on with the report it created, and what was changed since.
        const latest = await getMeasurementRequest(measurementRequest.id)
        if (latest.status !== 'COMPLETED' || latest.resultReportId === null) throw error
        const saved = await getReport(latest.resultReportId)
        return {
            id: saved.id,
            version: saved.version,
            corrections: remainingCorrections({ ...report, description: report.description ?? null }, saved),
            image: uncertainImages.some((sent) => sent !== image) ? image : null,
        }
    }
}
