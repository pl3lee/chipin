-- +goose Up
UPDATE activities a
SET payload = a.payload || jsonb_build_object('comment_id', c.id::text)
FROM expense_comments c
WHERE a.kind = 'comment_added'
  AND a.expense_id = c.expense_id
  AND a.actor_user_id = c.user_id
  AND a.created_at = c.created_at
  AND (a.payload ->> 'comment_body' IS NULL OR a.payload ->> 'comment_body' = c.body)
  AND NOT EXISTS (
      SELECT 1 FROM expense_comments c2
      WHERE c2.id <> c.id
        AND c2.expense_id = a.expense_id
        AND c2.user_id = a.actor_user_id
        AND c2.created_at = a.created_at
        AND (a.payload ->> 'comment_body' IS NULL OR a.payload ->> 'comment_body' = c2.body)
  );

UPDATE activities a
SET payload = a.payload - 'comment_body'
FROM expense_comments c
WHERE a.kind = 'comment_added'
  AND a.payload ->> 'comment_id' = c.id::text
  AND c.deleted_at IS NOT NULL;

UPDATE activity_recipients ar
SET push_state = 'skipped'
WHERE ar.push_state = 'pending'
  AND ar.activity_id IN (
      SELECT a.id FROM activities a
      JOIN expense_comments c ON c.id::text = a.payload ->> 'comment_id'
      WHERE a.kind = 'comment_added' AND c.deleted_at IS NOT NULL
  );

-- +goose Down
-- No-op: which bodies were cleared is not recorded, so the change cannot be reversed.
