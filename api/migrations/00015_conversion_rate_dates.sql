-- +goose Up
ALTER TABLE currency_conversions ADD COLUMN rate_dates jsonb;

-- +goose Down
ALTER TABLE currency_conversions DROP COLUMN rate_dates;
