-- +goose Up
-- Nullable, with no default and no NOT NULL: the API image before this
-- migration keeps inserting and reading users rows while it runs, so a
-- deployment that rolls the image back leaves the column in place and simply
-- never sets it.
ALTER TABLE users ADD COLUMN onboarded_at TIMESTAMPTZ;

-- Everyone who can sign in has already used ChipIn, so the first-run flow is
-- for the people who arrive after this migration: a new person, a placeholder
-- that is claimed later, or a person who signs up again after deleting an
-- account. A person holding a sign-in identity never sees it.
UPDATE users u
SET onboarded_at = NOW()
WHERE EXISTS (
    SELECT 1 FROM sign_in_identities si WHERE si.user_id = u.id
);

-- +goose Down
ALTER TABLE users DROP COLUMN onboarded_at;
