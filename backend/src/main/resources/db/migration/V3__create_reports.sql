CREATE TABLE reports (
    id BIGINT GENERATED ALWAYS AS IDENTITY,
    organization_id BIGINT NOT NULL,
    user_id BIGINT NOT NULL,
    latitude DOUBLE PRECISION NOT NULL,
    longitude DOUBLE PRECISION NOT NULL,
    snow_depth_cm NUMERIC(6,2) NOT NULL,
    surface_type VARCHAR(30),
    description VARCHAR(1000),
    image_key VARCHAR(500) NOT NULL,
    ai_surface_type VARCHAR(30),
    ai_analysis TEXT,
    ai_model VARCHAR(100),
    ai_status VARCHAR(20) NOT NULL,
    ai_analyzed_at TIMESTAMPTZ,
    confirmed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted_at TIMESTAMPTZ,
    version BIGINT NOT NULL DEFAULT 0,

    CONSTRAINT pk_reports PRIMARY KEY (id),
    CONSTRAINT uq_reports_organization_id UNIQUE (organization_id, id),
    CONSTRAINT fk_reports_organization FOREIGN KEY (organization_id)
        REFERENCES organizations (id) ON DELETE RESTRICT,
    -- A report cannot reference a user from another organization.
    CONSTRAINT fk_reports_organization_user FOREIGN KEY (organization_id, user_id)
        REFERENCES users (organization_id, id) ON DELETE RESTRICT,
    -- Bounded comparisons also exclude PostgreSQL NaN and infinities.
    CONSTRAINT ck_reports_latitude CHECK (latitude BETWEEN -90 AND 90),
    CONSTRAINT ck_reports_longitude CHECK (longitude BETWEEN -180 AND 180),
    CONSTRAINT ck_reports_snow_depth CHECK (
        snow_depth_cm >= 0 AND snow_depth_cm < 'Infinity'::NUMERIC
    ),
    CONSTRAINT ck_reports_image_key CHECK (length(btrim(image_key)) > 0),
    CONSTRAINT ck_reports_surface_type CHECK (surface_type IN (
        'LOOSE_SNOW', 'PACKED_SNOW', 'SLUSH', 'ICE',
        'WET_ASPHALT', 'DRY_ASPHALT', 'UNKNOWN'
    )),
    CONSTRAINT ck_reports_ai_surface_type CHECK (ai_surface_type IN (
        'LOOSE_SNOW', 'PACKED_SNOW', 'SLUSH', 'ICE',
        'WET_ASPHALT', 'DRY_ASPHALT', 'UNKNOWN'
    )),
    CONSTRAINT ck_reports_ai_status CHECK (
        ai_status IN ('PENDING', 'PROCESSING', 'COMPLETED', 'FAILED')
    ),
    CONSTRAINT ck_reports_ai_completion CHECK (
        ai_status <> 'COMPLETED' OR (ai_surface_type IS NOT NULL AND ai_analyzed_at IS NOT NULL)
    ),
    -- Human confirmation is independent of AI status and output.
    CONSTRAINT ck_reports_confirmation CHECK (
        (surface_type IS NULL) = (confirmed_at IS NULL)
    ),
    CONSTRAINT ck_reports_version CHECK (version >= 0)
);
