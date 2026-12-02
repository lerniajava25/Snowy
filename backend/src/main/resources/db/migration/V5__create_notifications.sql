CREATE TABLE notifications (
    id BIGINT GENERATED ALWAYS AS IDENTITY,
    organization_id BIGINT NOT NULL,
    user_id BIGINT NOT NULL,
    measurement_request_id BIGINT,
    title VARCHAR(255) NOT NULL,
    message VARCHAR(1000) NOT NULL,
    read_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT pk_notifications PRIMARY KEY (id),
    CONSTRAINT fk_notifications_organization FOREIGN KEY (organization_id)
        REFERENCES organizations (id) ON DELETE RESTRICT,
    -- Sharing organization_id prevents a recipient/request pair from crossing organizations.
    CONSTRAINT fk_notifications_recipient FOREIGN KEY (organization_id, user_id)
        REFERENCES users (organization_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_notifications_measurement_request FOREIGN KEY (organization_id, measurement_request_id)
        REFERENCES measurement_requests (organization_id, id) MATCH SIMPLE ON DELETE RESTRICT
);
