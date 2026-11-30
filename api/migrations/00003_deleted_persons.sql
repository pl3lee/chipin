-- +goose Up
-- A deleted person keeps their row so shared records (expenses, payments,
-- comments, conversions and activity) still add up for everyone else. The row
-- loses every identity (email, google_subject, avatar) and is read as a
-- placeholder-that-cannot-be-claimed through deleted_at.
ALTER TABLE users ADD COLUMN deleted_at TIMESTAMPTZ;
CREATE INDEX users_deleted_at_idx ON users (deleted_at) WHERE deleted_at IS NOT NULL;

-- +goose Down
DROP INDEX users_deleted_at_idx;
ALTER TABLE users DROP COLUMN deleted_at;
