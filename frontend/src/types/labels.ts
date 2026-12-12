import type { AiStatus, AssignmentType, MeasurementRequestStatus, Role, SurfaceType } from './api'

// Swedish display labels for the contract enums. The enum values themselves are never shown.

export const surfaceTypeLabels: Record<SurfaceType, string> = {
    LOOSE_SNOW: 'Lös snö',
    PACKED_SNOW: 'Packad snö',
    SLUSH: 'Slask',
    ICE: 'Is',
    WET_ASPHALT: 'Våt asfalt',
    DRY_ASPHALT: 'Torr asfalt',
    UNKNOWN: 'Okänt',
}

// The same values as the user picks them in the report flow, where UNKNOWN is "Annat" with an own description.
export const surfaceChoiceLabels: Record<SurfaceType, string> = { ...surfaceTypeLabels, UNKNOWN: 'Annat' }

export const aiStatusLabels: Record<AiStatus, string> = {
    PENDING: 'Väntar på analys',
    PROCESSING: 'Analyseras',
    COMPLETED: 'Analys klar',
    FAILED: 'Analysen misslyckades',
}

export const roleLabels: Record<Role, string> = {
    USER: 'Användare',
    AGENT: 'Agent',
    ADMIN: 'Administratör',
}

export const measurementRequestStatusLabels: Record<MeasurementRequestStatus, string> = {
    PENDING: 'Väntar',
    IN_PROGRESS: 'Pågår',
    COMPLETED: 'Klar',
    CANCELLED: 'Avbruten',
}

export const assignmentTypeLabels: Record<AssignmentType, string> = {
    INDIVIDUAL: 'Till en person',
    BROADCAST: 'Till alla',
}
