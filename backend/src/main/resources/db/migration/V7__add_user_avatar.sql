ALTER TABLE users
    ADD COLUMN avatar_key VARCHAR(500),
    ADD COLUMN avatar_updated_at TIMESTAMPTZ,
    ADD CONSTRAINT ck_users_avatar CHECK (
        (avatar_key IS NULL AND avatar_updated_at IS NULL)
        OR (avatar_key IS NOT NULL AND avatar_key ~ '[^[:space:]]' AND avatar_updated_at IS NOT NULL)
    );
