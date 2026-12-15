// Transport types copied from docs/openapi.yaml (components.schemas). Keep them in sync with the contract.
// Required nullable fields are typed `T | null`; optional fields use `?`.
// Cross-field rules the schema adds with if/then are noted in comments; the server enforces them.

// Shared primitives

// Integer 1..9007199254740991. Checked with Number.isSafeInteger when responses are read.
export type Id = number
// Integer 0..9007199254740991.
export type Version = number
// ISO 8601 UTC string ending in Z, e.g. "2026-12-02T12:30:00Z".
export type Instant = string
// Centimetres 0..9999.99 with at most two decimals.
export type SnowDepth = number

// Enums

export type Role = 'USER' | 'AGENT' | 'ADMIN'

export type SurfaceType = 'LOOSE_SNOW' | 'PACKED_SNOW' | 'SLUSH' | 'ICE' | 'WET_ASPHALT' | 'DRY_ASPHALT' | 'UNKNOWN'

export type AiStatus = 'PENDING' | 'PROCESSING' | 'COMPLETED' | 'FAILED'

export type AssignmentType = 'INDIVIDUAL' | 'BROADCAST'

export type MeasurementRequestStatus = 'PENDING' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED'

// Also a runtime list, so ApiError can ignore codes outside the contract.
export const PROBLEM_CODES = [
    'VALIDATION_FAILED',
    'CURRENT_PASSWORD_INVALID',
    'INVALID_REQUEST',
    'INVALID_IMAGE',
    'UNAUTHENTICATED',
    'INVALID_CREDENTIALS',
    'ACCESS_DENIED',
    'RESOURCE_NOT_FOUND',
    'REPORT_VERSION_CONFLICT',
    'INVALID_STATE_TRANSITION',
    'RECIPIENT_NOT_ELIGIBLE',
    'EMAIL_UNAVAILABLE',
    'ACTIVE_ADMIN_REQUIRED',
    'IMAGE_TOO_LARGE',
    'UNSUPPORTED_MEDIA_TYPE',
    'RATE_LIMITED',
    'INTERNAL_ERROR',
    'SERVICE_UNAVAILABLE',
] as const

export type ProblemCode = (typeof PROBLEM_CODES)[number]

// Authentication and identity

export type LoginRequest = {
    email: string
    password: string
}

export type ChangeOwnPasswordRequest = {
    currentPassword: string
    newPassword: string
}

export type LoginResponse = {
    accessToken: string
    tokenType: 'Bearer'
    expiresAt: Instant
}

export type OrganizationSummary = {
    id: Id
    name: string
}

export type CurrentUserResponse = {
    id: Id
    email: string
    firstName: string
    lastName: string
    role: Role
    organization: OrganizationSummary
    // PROPOSED – not in the contract yet, needs developer 4 (Marie). When the profile picture was last changed;
    // null means no picture. Missing from today's backend, and then no picture controls are shown.
    avatarUpdatedAt?: Instant | null
}

export type UserResponse = {
    id: Id
    organizationId: Id
    email: string
    firstName: string
    lastName: string
    role: Role
    enabled: boolean
    createdAt: Instant
    updatedAt: Instant
}

export type CreateUserRequest = {
    email: string
    password: string
    firstName: string
    lastName: string
    role: Role
    enabled?: boolean
}

export type UpdateUserRequest = {
    email?: string
    firstName?: string
    lastName?: string
    role?: Role
    enabled?: boolean
}

// Reports

// Sent as the JSON "report" part of the multipart ReportUpload, together with one image part.
export type CreateReportRequest = {
    latitude: number
    longitude: number
    snowDepthCm: SnowDepth
    // Max 1000 characters. Omitted or null means no description.
    description?: string | null
}

// PATCH: omitted fields stay unchanged; only description may be explicitly null (clears it).
// The contract also requires at least one field besides version (minProperties: 2).
export type UpdateReportRequest = {
    version: Version
    latitude?: number
    longitude?: number
    snowDepthCm?: SnowDepth
    description?: string | null
}

export type ConfirmSurfaceRequest = {
    version: Version
    surfaceType: SurfaceType
}

// surfaceType/confirmedAt are the user's confirmed values; the ai* fields are suggestions only.
// Rules: surfaceType and confirmedAt are both null or both set.
// When aiStatus is COMPLETED, aiSurfaceType and aiAnalyzedAt are set.
export type ReportResponse = {
    id: Id
    organizationId: Id
    userId: Id
    latitude: number
    longitude: number
    snowDepthCm: SnowDepth
    description: string | null
    surfaceType: SurfaceType | null
    confirmedAt: Instant | null
    aiStatus: AiStatus
    aiSurfaceType: SurfaceType | null
    aiAnalysis: string | null
    aiModel: string | null
    aiAnalyzedAt: Instant | null
    createdAt: Instant
    updatedAt: Instant
    // PROPOSED – not in the contract yet, needs developer 2 (Andreas). When a person last corrected the report;
    // unlike updatedAt, never set by the AI analysis. Missing from today's backend.
    editedAt?: Instant | null
    version: Version
}

// Rule: when aiStatus is COMPLETED, aiSurfaceType and aiAnalyzedAt are set.
export type AnalysisResponse = {
    reportId: Id
    version: Version
    aiStatus: AiStatus
    aiSurfaceType: SurfaceType | null
    aiAnalysis: string | null
    aiModel: string | null
    aiAnalyzedAt: Instant | null
}

// Measurement requests

// INDIVIDUAL requires assignedTo; BROADCAST omits it or sends null.
type CreateMeasurementRequestBase = {
    sourceReportId?: Id | null
    latitude: number
    longitude: number
    // 1..1000 characters, not blank.
    message: string
}

export type CreateMeasurementRequest =
    | (CreateMeasurementRequestBase & { assignmentType: 'INDIVIDUAL'; assignedTo: Id })
    | (CreateMeasurementRequestBase & { assignmentType: 'BROADCAST'; assignedTo?: null })

// Rules: resultReportId and completedAt are set only when COMPLETED (which also requires assignedTo).
// INDIVIDUAL and IN_PROGRESS requests always have assignedTo; a PENDING BROADCAST has none.
export type MeasurementRequestResponse = {
    id: Id
    organizationId: Id
    requestedBy: Id
    assignedTo: Id | null
    assignmentType: AssignmentType
    sourceReportId: Id | null
    resultReportId: Id | null
    latitude: number
    longitude: number
    message: string
    status: MeasurementRequestStatus
    createdAt: Instant
    updatedAt: Instant
    completedAt: Instant | null
}

// 201 from POST /measurement-requests/{id}/complete: the COMPLETED request and the new report it led to.
export type CompleteMeasurementResponse = {
    measurementRequest: MeasurementRequestResponse
    report: ReportResponse
}

// A person a request can be sent to. Deliberately without email, role or status.
export type RecipientResponse = {
    id: Id
    firstName: string
    lastName: string
}

// Notifications

export type NotificationResponse = {
    id: Id
    organizationId: Id
    userId: Id
    measurementRequestId: Id | null
    title: string
    message: string
    readAt: Instant | null
    createdAt: Instant
}

// AI agent (AGENT and ADMIN)

// question must contain at least one non-whitespace character.
export type AgentQueryRequest = {
    question: string
}

// answer is an AI suggestion, never a fact. reportIds are the reports the answer used (may be empty).
export type AgentQueryResponse = {
    answer: string
    reportIds: Id[]
    generatedAt: Instant
}

// Pagination

export type Page<T> = {
    items: T[]
    // 0..2147483647
    page: number
    // 1..100
    size: number
    totalElements: number
    totalPages: number
}

export type ReportPage = Page<ReportResponse>
export type UserPage = Page<UserResponse>
export type MeasurementRequestPage = Page<MeasurementRequestResponse>
export type RecipientPage = Page<RecipientResponse>
export type NotificationPage = Page<NotificationResponse>

// Errors (application/problem+json)

// code is an open vocabulary, e.g. REQUIRED, TYPE, RANGE, DECIMAL_SCALE, LENGTH, BLANK, ENUM, FORMAT, UNKNOWN_FIELD.
// field uses transport names, e.g. "report.snowDepthCm" for multipart.
export type FieldError = {
    field: string
    code: string
    message: string
}

// detail and message texts are English server text: branch on code, never show them to users.
export type Problem = {
    type: string
    title: string
    status: number
    detail: string
    instance: string
    code: ProblemCode
    errors?: FieldError[]
}
