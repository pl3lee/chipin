-- +goose Up
-- A Sign in with Apple identity, keyed by Apple's sub claim. One person can hold
-- several rows (an iCloud account on the phone and the same Apple ID through the
-- web). client_id names the Apple client (Services ID for web, bundle ID for the
-- app) that issued refresh_token; Apple's /auth/revoke needs both, and the token
-- is empty when Apple did not issue one.
CREATE TABLE apple_identities (
    id UUID PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    apple_subject TEXT NOT NULL UNIQUE,
    client_id TEXT NOT NULL DEFAULT '',
    email CITEXT,
    is_private_email BOOLEAN NOT NULL DEFAULT FALSE,
    refresh_token TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX apple_identities_user_id_idx ON apple_identities (user_id);

-- +goose Down
DROP TABLE apple_identities;
