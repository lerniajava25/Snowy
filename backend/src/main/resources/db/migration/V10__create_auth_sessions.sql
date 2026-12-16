CREATE TABLE auth_sessions (
    id UUID PRIMARY KEY,
    user_id BIGINT NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
    refresh_token_hash BYTEA NOT NULL UNIQUE CHECK (octet_length(refresh_token_hash) = 32),
    created_at TIMESTAMPTZ NOT NULL CHECK (isfinite(created_at)),
    expires_at TIMESTAMPTZ NOT NULL CHECK (isfinite(expires_at)),
    last_refreshed_at TIMESTAMPTZ,
    revoked_at TIMESTAMPTZ,
    CONSTRAINT ck_session_duration CHECK (expires_at = created_at + INTERVAL '120 hours'),
    CONSTRAINT ck_session_refresh CHECK (last_refreshed_at >= created_at AND last_refreshed_at < expires_at),
    CONSTRAINT ck_session_revocation CHECK (isfinite(revoked_at) AND revoked_at >= created_at)
);

CREATE INDEX ix_auth_sessions_user ON auth_sessions (user_id);
CREATE INDEX ix_auth_sessions_expiry ON auth_sessions (expires_at);

CREATE FUNCTION protect_session_lifetime() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.created_at IS DISTINCT FROM OLD.created_at OR NEW.expires_at IS DISTINCT FROM OLD.expires_at THEN
        RAISE EXCEPTION 'Session lifetime is immutable' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER immutable_session_lifetime
    BEFORE UPDATE OF created_at, expires_at ON auth_sessions
    FOR EACH ROW EXECUTE FUNCTION protect_session_lifetime();

CREATE TABLE used_refresh_tokens (
    token_hash BYTEA PRIMARY KEY CHECK (octet_length(token_hash) = 32),
    session_id UUID NOT NULL REFERENCES auth_sessions (id) ON DELETE CASCADE,
    used_at TIMESTAMPTZ NOT NULL CHECK (isfinite(used_at))
);

CREATE INDEX ix_used_refresh_tokens_session ON used_refresh_tokens (session_id);
