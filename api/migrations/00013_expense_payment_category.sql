-- +goose Up
UPDATE expenses SET category = 'general' WHERE kind = 'expense' AND category = 'payment';

-- +goose Down
-- No-op: which rows were rewritten is not recorded, so the change cannot be reversed.
