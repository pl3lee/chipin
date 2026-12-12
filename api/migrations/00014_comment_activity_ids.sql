-- +goose Up
UPDATE activities a
SET payload = a.payload || jsonb_build_object('comment_id', c.id::text)
FROM expense_comments c
WHERE a.kind = 'comment_added'
  AND a.expense_id = c.expense_id
  AND a.actor_user_id = c.user_id
  AND a.created_at = c.created_at;

UPDATE activities a
SET payload = a.payload - 'comment_body'
FROM expense_comments c
WHERE a.kind = 'comment_added'
  AND a.payload ->> 'comment_id' = c.id::text
  AND c.deleted_at IS NOT NULL;

-- +goose Down
-- No-op: which bodies were cleared is not recorded, so the change cannot be reversed.
