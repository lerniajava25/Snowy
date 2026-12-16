CREATE TABLE login_attempts (
    attempt_key BYTEA PRIMARY KEY,
    failed_attempts SMALLINT NOT NULL,
    window_started_at TIMESTAMPTZ,
    blocked_until TIMESTAMPTZ,

    CONSTRAINT ck_login_attempts_key CHECK (octet_length(attempt_key) = 32),
    CONSTRAINT ck_login_attempts_count CHECK (failed_attempts BETWEEN 0 AND 3),
    CONSTRAINT ck_login_attempts_window CHECK (
        (failed_attempts = 0) = (window_started_at IS NULL)
        AND isfinite(window_started_at) IS NOT FALSE
    ),
    CONSTRAINT ck_login_attempts_block CHECK (
        (failed_attempts = 3) = (blocked_until IS NOT NULL)
        AND (blocked_until IS NULL OR (isfinite(blocked_until) AND blocked_until > window_started_at))
    )
);

CREATE INDEX ix_login_attempts_window ON login_attempts (window_started_at)
    WHERE blocked_until IS NULL;
CREATE INDEX ix_login_attempts_block ON login_attempts (blocked_until)
    WHERE blocked_until IS NOT NULL;
