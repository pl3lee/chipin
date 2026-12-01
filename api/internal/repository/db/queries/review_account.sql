-- The App Review person and the data reset. Everything else about a person is
-- the ordinary account: this file only answers "who is the review person" and
-- "what of their own can a reset delete".

-- name: GetReviewPersonBySubject :one
SELECT u.id, u.email, u.name, u.avatar_url, u.default_currency,
       u.created_by_user_id, u.created_at, u.updated_at, u.deleted_at,
       TRUE AS has_identity
FROM sign_in_identities si
JOIN users u ON u.id = si.user_id
WHERE si.provider = sqlc.arg('provider')::text
  AND si.subject = sqlc.arg('subject')::text
  AND u.deleted_at IS NULL;

-- name: ListMembershipGroups :many
SELECT DISTINCT g.id, g.name
FROM groups g
JOIN group_members gm ON gm.group_id = g.id
WHERE gm.user_id = sqlc.arg('user_id')::uuid
ORDER BY g.name, g.id;

-- name: ListDirectExpensesForReset :many
-- Every direct expense the person is on, with whether the rest of it names only
-- their own placeholders: people they made, who never signed in and are not
-- deleted.
SELECT e.id, e.description,
       NOT EXISTS (
           SELECT 1
           FROM (
               SELECT p.user_id FROM expense_payers p WHERE p.expense_id = e.id
               UNION
               SELECT s.user_id FROM expense_shares s WHERE s.expense_id = e.id
               UNION
               SELECT a.user_id
               FROM expense_item_assignees a
               JOIN expense_items i ON i.id = a.item_id
               WHERE i.expense_id = e.id
               UNION
               SELECT c.user_id FROM expense_comments c WHERE c.expense_id = e.id
           ) named
           JOIN users u ON u.id = named.user_id
           WHERE named.user_id <> sqlc.arg('user_id')::uuid
             AND (
                 u.created_by_user_id IS DISTINCT FROM sqlc.arg('user_id')::uuid
                 OR u.deleted_at IS NOT NULL
                 OR EXISTS (SELECT 1 FROM sign_in_identities si WHERE si.user_id = u.id)
             )
       ) AS own_placeholders_only
FROM expenses e
WHERE e.group_id IS NULL
  AND (
      e.created_by_user_id = sqlc.arg('user_id')::uuid
      OR EXISTS (SELECT 1 FROM expense_payers p WHERE p.expense_id = e.id AND p.user_id = sqlc.arg('user_id')::uuid)
      OR EXISTS (SELECT 1 FROM expense_shares s WHERE s.expense_id = e.id AND s.user_id = sqlc.arg('user_id')::uuid)
  )
ORDER BY e.id;

-- name: DeleteDirectExpenses :exec
DELETE FROM expenses
WHERE id = ANY(sqlc.arg('expense_ids')::uuid[]);

-- name: ListResettablePlaceholders :many
-- Placeholders the person made that nothing names any more. It runs after their
-- groups and direct expenses are gone, so what is left is only theirs.
SELECT u.id
FROM users u
WHERE u.created_by_user_id = sqlc.arg('user_id')::uuid
  AND u.deleted_at IS NULL
  AND NOT EXISTS (SELECT 1 FROM sign_in_identities si WHERE si.user_id = u.id)
  AND NOT EXISTS (SELECT 1 FROM group_members gm WHERE gm.user_id = u.id)
  AND NOT EXISTS (SELECT 1 FROM expense_payers p WHERE p.user_id = u.id)
  AND NOT EXISTS (SELECT 1 FROM expense_shares s WHERE s.user_id = u.id)
  AND NOT EXISTS (SELECT 1 FROM expense_item_assignees ia WHERE ia.user_id = u.id)
  AND NOT EXISTS (SELECT 1 FROM expense_comments c WHERE c.user_id = u.id)
  AND NOT EXISTS (SELECT 1 FROM groups g WHERE g.created_by_user_id = u.id)
  AND NOT EXISTS (SELECT 1 FROM recurring_schedules rs WHERE rs.created_by_user_id = u.id)
ORDER BY u.id;

-- name: DeleteUsers :exec
DELETE FROM users
WHERE id = ANY(sqlc.arg('user_ids')::uuid[]);
