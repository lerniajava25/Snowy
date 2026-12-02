-- Primary keys, composite unique constraints, and lower(email) already have indexes.
CREATE INDEX idx_reports_organization_created_active
    ON reports (organization_id, created_at DESC, id DESC)
    WHERE deleted_at IS NULL;

-- Include historical rows for referencing-user foreign key checks.
-- Normal own-report queries must still filter deleted_at IS NULL.
CREATE INDEX idx_reports_organization_user_created
    ON reports (organization_id, user_id, created_at DESC, id DESC);

CREATE INDEX idx_reports_organization_surface_created_active
    ON reports (organization_id, surface_type, created_at DESC)
    WHERE deleted_at IS NULL;

CREATE INDEX idx_reports_organization_coordinates_active
    ON reports (organization_id, latitude, longitude)
    WHERE deleted_at IS NULL;

CREATE INDEX idx_measurement_requests_organization_status_created
    ON measurement_requests (organization_id, status, created_at DESC, id DESC);

CREATE INDEX idx_measurement_requests_organization_assignee_status_created
    ON measurement_requests (organization_id, assigned_to, status, created_at DESC);

CREATE INDEX idx_measurement_requests_organization_requester
    ON measurement_requests (organization_id, requested_by);

CREATE INDEX idx_measurement_requests_organization_source_report
    ON measurement_requests (organization_id, source_report_id)
    WHERE source_report_id IS NOT NULL;

CREATE INDEX idx_measurement_requests_organization_result_report
    ON measurement_requests (organization_id, result_report_id)
    WHERE result_report_id IS NOT NULL;

-- This inbox index also supports unread filtering; no dedicated unread index yet.
CREATE INDEX idx_notifications_organization_user_created
    ON notifications (organization_id, user_id, created_at DESC, id DESC);

CREATE INDEX idx_notifications_organization_measurement_request
    ON notifications (organization_id, measurement_request_id)
    WHERE measurement_request_id IS NOT NULL;
