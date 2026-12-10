-- +goose Up
-- Migration 00010 was used by the earlier itemized-draft feature branch.
ALTER TABLE expenses ADD COLUMN let_people_claim_items BOOLEAN NOT NULL DEFAULT FALSE;

CREATE TABLE expense_item_claim_confirmations (
    expense_id UUID NOT NULL REFERENCES expenses (id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    PRIMARY KEY (expense_id, user_id)
);

UPDATE expenses e
SET let_people_claim_items = TRUE
WHERE e.kind = 'expense' AND e.split_method = 'itemized' AND e.group_id IS NOT NULL
  AND e.deleted_at IS NULL AND e.recurring_schedule_id IS NULL
  AND NOT EXISTS (
      SELECT 1 FROM recurring_schedules s WHERE s.template_expense_id = e.id AND s.stopped_at IS NULL
  )
  AND EXISTS (
      SELECT 1 FROM expense_items i WHERE i.expense_id = e.id
        AND NOT EXISTS (SELECT 1 FROM expense_item_assignees a WHERE a.item_id = i.id)
  );

-- +goose Down
DROP TABLE expense_item_claim_confirmations;
ALTER TABLE expenses DROP COLUMN let_people_claim_items;
