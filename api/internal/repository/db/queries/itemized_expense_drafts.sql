-- name: InsertItemizedExpenseDraft :exec
INSERT INTO itemized_expense_drafts (id, group_id, creator_id, state, via_agent)
VALUES (sqlc.arg(id), sqlc.arg(group_id), sqlc.arg(creator_id), sqlc.arg(state), sqlc.arg(via_agent));

-- name: ListOpenItemizedExpenseDrafts :many
SELECT d.* FROM itemized_expense_drafts d
JOIN users creator ON creator.id = d.creator_id AND creator.deleted_at IS NULL
JOIN group_members owner ON owner.group_id = d.group_id AND owner.user_id = d.creator_id AND owner.removed_at IS NULL
JOIN group_members viewer ON viewer.group_id = d.group_id AND viewer.user_id = sqlc.arg(actor_id) AND viewer.removed_at IS NULL
WHERE d.group_id = sqlc.arg(group_id) AND d.posted_expense_id IS NULL AND NOT d.cancelled
ORDER BY d.id DESC;

-- name: GetItemizedExpenseDraft :one
SELECT d.* FROM itemized_expense_drafts d
JOIN users creator ON creator.id = d.creator_id
JOIN group_members viewer ON viewer.group_id = d.group_id AND viewer.user_id = sqlc.arg(actor_id) AND viewer.removed_at IS NULL
WHERE d.id = sqlc.arg(id) AND d.group_id = sqlc.arg(group_id) AND NOT d.cancelled
  AND (d.posted_expense_id IS NOT NULL OR (
      creator.deleted_at IS NULL AND EXISTS (
          SELECT 1 FROM group_members owner
          WHERE owner.group_id = d.group_id AND owner.user_id = d.creator_id AND owner.removed_at IS NULL
      )
  ));

-- name: LockItemizedExpenseDraft :one
SELECT id FROM itemized_expense_drafts WHERE id = sqlc.arg(id) AND group_id = sqlc.arg(group_id) FOR UPDATE;

-- name: LockItemizedExpenseDraftsNamingPerson :many
SELECT d.* FROM itemized_expense_drafts d
WHERE d.posted_expense_id IS NULL AND NOT d.cancelled
  AND (d.state @> jsonb_build_object('ParticipantIDs', jsonb_build_array(sqlc.arg(person_id)::uuid))
      OR d.state @> jsonb_build_object('Payers', jsonb_build_array(jsonb_build_object('Person', jsonb_build_object('ID', sqlc.arg(person_id)::uuid)))))
ORDER BY d.id
FOR UPDATE;

-- name: UpdateItemizedExpenseDraft :exec
UPDATE itemized_expense_drafts
SET state = sqlc.arg(state),
    posted_expense_id = sqlc.narg(posted_expense_id),
    cancelled = sqlc.arg(cancelled)
WHERE id = sqlc.arg(id);
