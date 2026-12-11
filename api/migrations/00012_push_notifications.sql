-- +goose Up
CREATE TABLE push_devices (
    token TEXT PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    platform TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (platform IN ('ios', 'android')),
    CHECK (char_length(token) BETWEEN 1 AND 200)
);
CREATE INDEX push_devices_user_idx ON push_devices (user_id);

ALTER TABLE users
    ADD COLUMN push_expenses BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN push_payments BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN push_comments BOOLEAN NOT NULL DEFAULT TRUE;

-- 'none' never pushes: the actor's own row and rows recorded before this feature.
ALTER TABLE activity_recipients ADD COLUMN push_state TEXT NOT NULL DEFAULT 'none';
ALTER TABLE activity_recipients ADD CONSTRAINT activity_recipients_push_state_check
    CHECK (push_state IN ('none', 'pending', 'sent', 'skipped'));
CREATE INDEX activity_recipients_pending_push_idx ON activity_recipients (user_id)
    WHERE push_state = 'pending';

-- +goose Down
DROP INDEX activity_recipients_pending_push_idx;
ALTER TABLE activity_recipients DROP CONSTRAINT activity_recipients_push_state_check;
ALTER TABLE activity_recipients DROP COLUMN push_state;
ALTER TABLE users
    DROP COLUMN push_comments,
    DROP COLUMN push_payments,
    DROP COLUMN push_expenses;
DROP TABLE push_devices;
