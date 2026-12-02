CREATE TABLE measurement_requests (
    id BIGINT GENERATED ALWAYS AS IDENTITY,
    organization_id BIGINT NOT NULL,
    requested_by BIGINT NOT NULL,
    assigned_to BIGINT,
    assignment_type VARCHAR(20) NOT NULL,
    source_report_id BIGINT,
    result_report_id BIGINT,
    latitude DOUBLE PRECISION NOT NULL,
    longitude DOUBLE PRECISION NOT NULL,
    message VARCHAR(1000) NOT NULL,
    status VARCHAR(20) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    completed_at TIMESTAMPTZ,

    CONSTRAINT pk_measurement_requests PRIMARY KEY (id),
    CONSTRAINT uq_measurement_requests_organization_id UNIQUE (organization_id, id),
    CONSTRAINT fk_measurement_requests_organization FOREIGN KEY (organization_id)
        REFERENCES organizations (id) ON DELETE RESTRICT,
    -- Every related user and report must belong to this organization.
    CONSTRAINT fk_measurement_requests_requester FOREIGN KEY (organization_id, requested_by)
        REFERENCES users (organization_id, id) ON DELETE RESTRICT,
    -- MATCH SIMPLE permits an absent optional reference, not a cross-organization one.
    CONSTRAINT fk_measurement_requests_assignee FOREIGN KEY (organization_id, assigned_to)
        REFERENCES users (organization_id, id) MATCH SIMPLE ON DELETE RESTRICT,
    CONSTRAINT fk_measurement_requests_source_report FOREIGN KEY (organization_id, source_report_id)
        REFERENCES reports (organization_id, id) MATCH SIMPLE ON DELETE RESTRICT,
    CONSTRAINT fk_measurement_requests_result_report FOREIGN KEY (organization_id, result_report_id)
        REFERENCES reports (organization_id, id) MATCH SIMPLE ON DELETE RESTRICT,
    CONSTRAINT ck_measurement_requests_latitude CHECK (latitude BETWEEN -90 AND 90),
    CONSTRAINT ck_measurement_requests_longitude CHECK (longitude BETWEEN -180 AND 180),
    CONSTRAINT ck_measurement_requests_assignment_type CHECK (
        assignment_type IN ('INDIVIDUAL', 'BROADCAST')
    ),
    CONSTRAINT ck_measurement_requests_status CHECK (
        status IN ('PENDING', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED')
    ),
    CONSTRAINT ck_measurement_requests_individual_assignee CHECK (
        assignment_type <> 'INDIVIDUAL' OR assigned_to IS NOT NULL
    ),
    CONSTRAINT ck_measurement_requests_pending_broadcast CHECK (
        assignment_type <> 'BROADCAST' OR status <> 'PENDING' OR assigned_to IS NULL
    ),
    CONSTRAINT ck_measurement_requests_accepted_assignee CHECK (
        status NOT IN ('IN_PROGRESS', 'COMPLETED') OR assigned_to IS NOT NULL
    ),
    -- Completion fields are present only for completed requests.
    CONSTRAINT ck_measurement_requests_completion CHECK (
        (status = 'COMPLETED' AND result_report_id IS NOT NULL AND completed_at IS NOT NULL)
        OR (status <> 'COMPLETED' AND result_report_id IS NULL AND completed_at IS NULL)
    ),
    CONSTRAINT ck_measurement_requests_distinct_reports CHECK (
        source_report_id IS NULL OR result_report_id IS NULL OR source_report_id <> result_report_id
    )
);

-- Services must enforce atomic acceptance and create a fresh assignee-owned
-- result report in the same transaction as completion; these are not row checks.
