-- +goose Up
-- Nullable, with no default and no NOT NULL, so the API image before this
-- migration can keep inserting rows and a rollback leaves the column in place.
ALTER TABLE users ADD COLUMN onboarded_at TIMESTAMPTZ;

UPDATE users u
SET onboarded_at = NOW()
WHERE EXISTS (
    SELECT 1 FROM sign_in_identities si WHERE si.user_id = u.id
);

-- +goose Down
ALTER TABLE users DROP COLUMN onboarded_at;
