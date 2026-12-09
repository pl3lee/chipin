-- +goose Up
CREATE TABLE itemized_expense_drafts (
    id UUID PRIMARY KEY,
    group_id UUID NOT NULL REFERENCES groups (id) ON DELETE CASCADE,
    creator_id UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    state JSONB NOT NULL CHECK (jsonb_typeof(state) = 'object'),
    via_agent BOOLEAN NOT NULL,
    posted_expense_id UUID UNIQUE REFERENCES expenses (id) ON DELETE CASCADE,
    cancelled BOOLEAN NOT NULL DEFAULT FALSE,
    CHECK (NOT cancelled OR posted_expense_id IS NULL)
);

CREATE INDEX itemized_expense_drafts_open_group_idx
    ON itemized_expense_drafts (group_id, id DESC)
    WHERE posted_expense_id IS NULL AND NOT cancelled;

-- +goose Down
DROP TABLE itemized_expense_drafts;
