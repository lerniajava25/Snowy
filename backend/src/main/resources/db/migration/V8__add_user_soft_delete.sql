ALTER TABLE users
    ADD COLUMN deleted_at TIMESTAMPTZ,
    ADD CONSTRAINT ck_users_deleted_disabled CHECK (deleted_at IS NULL OR NOT enabled);
