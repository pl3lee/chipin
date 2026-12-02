-- name: LockAccount :one
-- Holds the person row for the whole deletion so two deletes cannot interleave.
-- NO KEY UPDATE, not UPDATE: a member adding an expense holds a key-share lock on
-- the group row and then takes one on this row through the payer foreign key.
-- A full row lock here, taken before the group locks, closes a wait cycle with
-- that add and Postgres kills one side with 40P01. NO KEY UPDATE still conflicts
-- with itself, so a second deletion waits.
SELECT id FROM users WHERE id = sqlc.arg(id)::uuid FOR NO KEY UPDATE;

-- name: LockMemberGroups :many
-- Locks every group the person is or ever was in, in one order, so a join or an
-- add waits for the deletion: whoever gets the lock first decides whether the
-- group is empty. The set matches ListPrivateGroupIDs, which does not care
-- whether the membership was removed.
SELECT g.id
FROM groups g
JOIN group_members gm ON gm.group_id = g.id
WHERE gm.user_id = sqlc.arg(user_id)::uuid
ORDER BY g.id
FOR UPDATE OF g;

-- name: LockGroupPeople :many
-- Locks the placeholders whose identity status decides whether a group is
-- private. The deletion holds the group locks first; a concurrent sign-in
-- therefore waits here and the fresh ListPrivateGroupIDs below sees its
-- identity.
SELECT u.id
FROM users u
WHERE u.id <> sqlc.arg('user_id')::uuid
  AND u.deleted_at IS NULL
  AND NOT EXISTS (SELECT 1 FROM sign_in_identities si WHERE si.user_id = u.id)
  AND (
      EXISTS (
          SELECT 1 FROM group_members gm
          WHERE gm.user_id = u.id AND gm.group_id = ANY(sqlc.arg('group_ids')::uuid[])
      )
      OR EXISTS (
          SELECT 1 FROM expense_payers p JOIN expenses e ON e.id = p.expense_id
          WHERE p.user_id = u.id AND e.group_id = ANY(sqlc.arg('group_ids')::uuid[])
      )
      OR EXISTS (
          SELECT 1 FROM expense_shares s JOIN expenses e ON e.id = s.expense_id
          WHERE s.user_id = u.id AND e.group_id = ANY(sqlc.arg('group_ids')::uuid[])
      )
      OR EXISTS (
          SELECT 1 FROM expense_item_assignees a
          JOIN expense_items i ON i.id = a.item_id
          JOIN expenses e ON e.id = i.expense_id
          WHERE a.user_id = u.id AND e.group_id = ANY(sqlc.arg('group_ids')::uuid[])
      )
      OR EXISTS (
          SELECT 1 FROM expense_comments c JOIN expenses e ON e.id = c.expense_id
          WHERE c.user_id = u.id AND e.group_id = ANY(sqlc.arg('group_ids')::uuid[])
      )
  )
ORDER BY u.id
FOR NO KEY UPDATE;

-- name: MarkPersonDeleted :one
-- Turns a person into a deleted person: the row stays so shared records still
-- add up, but it keeps no identity (email, avatar) and no
-- profile settings, and deleted_at stops it being treated as a placeholder.
UPDATE users
SET name = sqlc.arg(name)::text,
    email = NULL,
    avatar_url = '',
    default_currency = sqlc.arg(default_currency)::text,
    deleted_at = sqlc.arg(deleted_at),
    updated_at = sqlc.arg(deleted_at)
WHERE id = sqlc.arg(id)::uuid
  AND deleted_at IS NULL
RETURNING id, email, EXISTS (SELECT 1 FROM sign_in_identities si WHERE si.user_id = users.id) AS has_identity, name, avatar_url, default_currency, created_by_user_id, created_at, updated_at, deleted_at;

-- name: ListPrivateGroupIDs :many
-- Groups where nobody else has anything: no other person who signed in is or
-- ever was a member, and no such person is on a record in the group. Those go
-- with the person; a group someone else shared stays, with Deleted user in it.
SELECT gm.group_id
FROM group_members gm
WHERE gm.user_id = sqlc.arg(user_id)::uuid
  AND NOT EXISTS (
      SELECT 1
      FROM group_members other
      JOIN users u ON u.id = other.user_id
      WHERE other.group_id = gm.group_id
        AND other.user_id <> sqlc.arg(user_id)::uuid
        AND EXISTS (SELECT 1 FROM sign_in_identities si WHERE si.user_id = u.id)
        AND u.deleted_at IS NULL
  )
  AND NOT EXISTS (
      SELECT 1
      FROM expenses e
      WHERE e.group_id = gm.group_id
        AND (
            EXISTS (
                SELECT 1
                FROM expense_payers p
                JOIN users u ON u.id = p.user_id
                WHERE p.expense_id = e.id
                  AND p.user_id <> sqlc.arg(user_id)::uuid
                  AND EXISTS (SELECT 1 FROM sign_in_identities si WHERE si.user_id = u.id)
                  AND u.deleted_at IS NULL
            )
            OR EXISTS (
                SELECT 1
                FROM expense_shares s
                JOIN users u ON u.id = s.user_id
                WHERE s.expense_id = e.id
                  AND s.user_id <> sqlc.arg(user_id)::uuid
                  AND EXISTS (SELECT 1 FROM sign_in_identities si WHERE si.user_id = u.id)
                  AND u.deleted_at IS NULL
            )
            OR EXISTS (
                SELECT 1
                FROM expense_item_assignees a
                JOIN expense_items i ON i.id = a.item_id
                JOIN users u ON u.id = a.user_id
                WHERE i.expense_id = e.id
                  AND a.user_id <> sqlc.arg(user_id)::uuid
                  AND EXISTS (SELECT 1 FROM sign_in_identities si WHERE si.user_id = u.id)
                  AND u.deleted_at IS NULL
            )
            OR EXISTS (
                SELECT 1
                FROM expense_comments c
                JOIN users u ON u.id = c.user_id
                WHERE c.expense_id = e.id
                  AND c.user_id <> sqlc.arg(user_id)::uuid
                  AND EXISTS (SELECT 1 FROM sign_in_identities si WHERE si.user_id = u.id)
                  AND u.deleted_at IS NULL
            )
        )
  );

-- name: ListReceiptPathsForGroups :many
SELECT receipt_path
FROM expenses
WHERE group_id = ANY(sqlc.arg(group_ids)::uuid[])
  AND receipt_path IS NOT NULL;

-- name: DeleteGroups :exec
DELETE FROM groups
WHERE id = ANY(sqlc.arg(group_ids)::uuid[]);

-- name: DeleteRecurringSchedulesForUser :exec
-- The expenses a schedule already created stay; only the schedule that would
-- create more goes.
DELETE FROM recurring_schedules
WHERE created_by_user_id = sqlc.arg(user_id)::uuid;

-- name: DeleteActivityRecipientsForUser :exec
DELETE FROM activity_recipients
WHERE user_id = sqlc.arg(user_id)::uuid;

-- name: DeleteAgentRegistrationsForUser :exec
DELETE FROM agent_registrations
WHERE claimed_by_user_id = sqlc.arg(user_id)::uuid;

-- name: DeleteAPIKeysForUser :exec
DELETE FROM api_keys
WHERE user_id = sqlc.arg(user_id)::uuid;

-- name: QueueAppleTokenRevocationsForUser :many
-- Copies the person's Apple refresh tokens into the retry queue. It has to run
-- before the identities are deleted, and in the deletion's transaction, so a
-- committed deletion can never lose a token it still has to revoke.
INSERT INTO apple_token_revocations (id, user_id, client_id, refresh_token, created_at)
SELECT uuid_generate_v7(), si.user_id, si.client_id, si.refresh_token, sqlc.arg('created_at')
FROM sign_in_identities si
WHERE si.user_id = sqlc.arg('user_id')::uuid
  AND si.provider = 'apple'
  AND si.refresh_token IS NOT NULL
  AND si.refresh_token <> ''
ON CONFLICT (client_id, refresh_token) DO NOTHING
RETURNING id, user_id, client_id, refresh_token, created_at, attempts, last_attempt_at;

-- name: QueueAppleTokenRevocation :exec
-- Queues one token the person disconnecting Apple still has to have revoked. It
-- runs in the delete's transaction, so a committed disconnect can never lose the
-- token the identity row held.
INSERT INTO apple_token_revocations (id, user_id, client_id, refresh_token, created_at)
SELECT uuid_generate_v7(), sqlc.arg('user_id')::uuid, sqlc.arg('client_id'), sqlc.arg('refresh_token'), sqlc.arg('created_at')
WHERE sqlc.arg('client_id')::text <> ''
  AND sqlc.arg('refresh_token')::text <> ''
ON CONFLICT (client_id, refresh_token) DO NOTHING;

-- name: ListPendingAppleTokenRevocations :many
SELECT id, user_id, client_id, refresh_token, created_at, attempts, last_attempt_at
FROM apple_token_revocations
ORDER BY last_attempt_at NULLS FIRST, created_at
LIMIT 100;

-- name: DeleteAppleTokenRevocation :exec
DELETE FROM apple_token_revocations
WHERE id = sqlc.arg('id')::uuid;

-- name: RecordAppleTokenRevocationFailure :exec
UPDATE apple_token_revocations
SET attempts = attempts + 1,
    last_attempt_at = sqlc.arg('attempted_at')
WHERE id = sqlc.arg('id')::uuid;

-- name: DeleteStaleAppleTokenRevocations :execrows
-- A token Apple has refused for long enough is given up on: keeping it forever
-- cannot do more than a bounded retry. The log line is the record.
DELETE FROM apple_token_revocations
WHERE created_at < sqlc.arg('older_than')::timestamptz;
