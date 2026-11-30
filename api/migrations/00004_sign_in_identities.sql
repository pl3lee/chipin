-- +goose Up
-- One row per way a person signs in. The subject is the provider's own id for
-- the account, so a person may hold several identities, and a person is a
-- member exactly when a row points at them. This replaces users.google_subject
-- and the never-released apple_identities table.
CREATE TABLE sign_in_identities (
    id UUID PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    provider TEXT NOT NULL CHECK (provider IN ('google', 'apple')),
    subject TEXT NOT NULL,
    client_id TEXT NOT NULL DEFAULT '',
    email CITEXT,
    email_verified BOOLEAN NOT NULL DEFAULT FALSE,
    email_authoritative BOOLEAN NOT NULL DEFAULT FALSE,
    is_private_email BOOLEAN NOT NULL DEFAULT FALSE,
    refresh_token TEXT,
    created_at TIMESTAMPTZ NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL,
    UNIQUE (provider, subject)
);

CREATE INDEX sign_in_identities_user_id_idx ON sign_in_identities (user_id);
CREATE INDEX sign_in_identities_email_idx
    ON sign_in_identities (email) WHERE email IS NOT NULL;

-- Linking by email asks whether a member holds an identity that was recorded
-- as authoritative for the address, so keep that lookup small.
CREATE INDEX sign_in_identities_authoritative_email_idx
    ON sign_in_identities (user_id, email)
    WHERE email_authoritative AND email IS NOT NULL;

-- Every existing member is a Google member: move the subject the users row kept
-- into an identity row. Whether Google ever verified the address was never
-- recorded, so migrated rows are not authoritative until the next sign-in.
INSERT INTO sign_in_identities (
    id, user_id, provider, subject, client_id, email,
    email_verified, email_authoritative, is_private_email, created_at, updated_at
)
SELECT gen_random_uuid(), id, 'google', google_subject, '', email,
       FALSE, FALSE, FALSE, created_at, updated_at
FROM users
WHERE google_subject IS NOT NULL;

ALTER TABLE users DROP COLUMN google_subject;

-- +goose Down
ALTER TABLE users ADD COLUMN google_subject TEXT;
CREATE UNIQUE INDEX users_google_subject_key ON users (google_subject);

UPDATE users u
SET google_subject = si.subject
FROM sign_in_identities si
WHERE si.user_id = u.id
  AND si.provider = 'google';

DROP TABLE sign_in_identities;
