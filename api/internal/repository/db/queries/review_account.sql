-- The App Review person and the data reset.

-- name: GetReviewPersonBySubject :one
SELECT u.id, u.email, u.name, u.avatar_url, u.default_currency,
       u.created_by_user_id, u.created_at, u.updated_at, u.onboarded_at,
       u.deleted_at,
       TRUE AS has_identity
FROM sign_in_identities si
JOIN users u ON u.id = si.user_id
WHERE si.provider = sqlc.arg('provider')::text
  AND si.subject = sqlc.arg('subject')::text
  AND u.deleted_at IS NULL;

-- name: ListGroupsForReset :many
-- Every group the person is in, with whether a reset may delete it: no other
-- person it names may have signed in, now or at any time.
WITH involved AS (
    SELECT gm.group_id, gm.user_id FROM group_members gm
    UNION
    SELECT e.group_id, e.created_by_user_id FROM expenses e WHERE e.group_id IS NOT NULL
    UNION
    SELECT e.group_id, p.user_id FROM expense_payers p JOIN expenses e ON e.id = p.expense_id WHERE e.group_id IS NOT NULL
    UNION
    SELECT e.group_id, s.user_id FROM expense_shares s JOIN expenses e ON e.id = s.expense_id WHERE e.group_id IS NOT NULL
    UNION
    SELECT e.group_id, ia.user_id
    FROM expense_item_assignees ia
    JOIN expense_items i ON i.id = ia.item_id
    JOIN expenses e ON e.id = i.expense_id
    WHERE e.group_id IS NOT NULL
    UNION
    SELECT e.group_id, c.user_id FROM expense_comments c JOIN expenses e ON e.id = c.expense_id WHERE e.group_id IS NOT NULL
    UNION
    SELECT g.id, g.created_by_user_id FROM groups g
    UNION
    SELECT e.group_id, rs.created_by_user_id
    FROM recurring_schedules rs
    JOIN expenses e ON e.id = rs.template_expense_id
    WHERE e.group_id IS NOT NULL
    UNION
    SELECT cc.group_id, cc.created_by_user_id FROM currency_conversions cc WHERE cc.group_id IS NOT NULL
)
SELECT g.id, g.name,
       NOT EXISTS (
           SELECT 1
           FROM involved
           JOIN users u ON u.id = involved.user_id
           WHERE involved.group_id = g.id
             AND involved.user_id <> sqlc.arg('user_id')::uuid
             AND (
                 u.created_by_user_id IS DISTINCT FROM sqlc.arg('user_id')::uuid
                 OR u.deleted_at IS NOT NULL
                 OR EXISTS (SELECT 1 FROM sign_in_identities si WHERE si.user_id = u.id)
             )
       ) AS resettable
FROM groups g
JOIN group_members gm ON gm.group_id = g.id AND gm.user_id = sqlc.arg('user_id')::uuid
ORDER BY g.name, g.id;

-- name: LockCreatedPlaceholders :many
-- FOR UPDATE, not FOR NO KEY UPDATE: a new identity or friendship takes FOR
-- KEY SHARE on the placeholder, which a weaker lock lets through.
SELECT u.id
FROM users u
WHERE u.created_by_user_id = sqlc.arg('user_id')::uuid
  AND u.id <> sqlc.arg('user_id')::uuid
ORDER BY u.id
FOR UPDATE;

-- name: LockDirectExpensesForReset :many
SELECT e.id
FROM expenses e
WHERE e.group_id IS NULL
  AND (
      e.created_by_user_id = sqlc.arg('user_id')::uuid
      OR EXISTS (SELECT 1 FROM expense_payers p WHERE p.expense_id = e.id AND p.user_id = sqlc.arg('user_id')::uuid)
      OR EXISTS (SELECT 1 FROM expense_shares s WHERE s.expense_id = e.id AND s.user_id = sqlc.arg('user_id')::uuid)
  )
ORDER BY e.id
FOR UPDATE;

-- name: LockDirectConversionsForReset :many
SELECT cc.id
FROM currency_conversions cc
WHERE cc.group_id IS NULL
  AND (cc.person_low_id = sqlc.arg('user_id')::uuid OR cc.person_high_id = sqlc.arg('user_id')::uuid)
ORDER BY cc.id
FOR UPDATE;

-- name: ListDirectExpensesForReset :many
-- Direct expenses that are not conversion legs, with whether a reset may delete
-- them.
WITH named AS (
    SELECT p.expense_id, p.user_id FROM expense_payers p
    UNION
    SELECT s.expense_id, s.user_id FROM expense_shares s
    UNION
    SELECT i.expense_id, ia.user_id FROM expense_item_assignees ia JOIN expense_items i ON i.id = ia.item_id
    UNION
    SELECT c.expense_id, c.user_id FROM expense_comments c
    UNION
    SELECT e.id, e.created_by_user_id FROM expenses e
)
SELECT e.id, e.description,
       NOT EXISTS (
           SELECT 1
           FROM named
           JOIN users u ON u.id = named.user_id
           WHERE named.expense_id = e.id
             AND named.user_id <> sqlc.arg('user_id')::uuid
             AND (
                 u.created_by_user_id IS DISTINCT FROM sqlc.arg('user_id')::uuid
                 OR u.deleted_at IS NOT NULL
                 OR EXISTS (SELECT 1 FROM sign_in_identities si WHERE si.user_id = u.id)
             )
       ) AS own_placeholders_only
FROM expenses e
WHERE e.group_id IS NULL
  AND e.conversion_id IS NULL
  AND (
      e.created_by_user_id = sqlc.arg('user_id')::uuid
      OR EXISTS (SELECT 1 FROM expense_payers p WHERE p.expense_id = e.id AND p.user_id = sqlc.arg('user_id')::uuid)
      OR EXISTS (SELECT 1 FROM expense_shares s WHERE s.expense_id = e.id AND s.user_id = sqlc.arg('user_id')::uuid)
  )
ORDER BY e.id;

-- name: ListDirectConversionsForReset :many
SELECT cc.id,
       NOT EXISTS (
           SELECT 1
           FROM users u
           WHERE u.id IN (cc.person_low_id, cc.person_high_id)
             AND u.id <> sqlc.arg('user_id')::uuid
             AND (
                 u.created_by_user_id IS DISTINCT FROM sqlc.arg('user_id')::uuid
                 OR u.deleted_at IS NOT NULL
                 OR EXISTS (SELECT 1 FROM sign_in_identities si WHERE si.user_id = u.id)
             )
       ) AS own_placeholders_only
FROM currency_conversions cc
WHERE cc.group_id IS NULL
  AND (cc.person_low_id = sqlc.arg('user_id')::uuid OR cc.person_high_id = sqlc.arg('user_id')::uuid)
ORDER BY cc.id;

-- name: ListResettablePlaceholders :many
-- Placeholders the person made that the planned deletions leave unreferenced.
SELECT u.id
FROM users u
WHERE u.created_by_user_id = sqlc.arg('user_id')::uuid
  AND u.id <> sqlc.arg('user_id')::uuid
  AND u.deleted_at IS NULL
  AND NOT EXISTS (SELECT 1 FROM sign_in_identities si WHERE si.user_id = u.id)
  AND NOT EXISTS (
      SELECT 1 FROM group_members gm
      WHERE gm.user_id = u.id
        AND NOT (gm.group_id = ANY(sqlc.arg('group_ids')::uuid[]))
  )
  AND NOT EXISTS (
      SELECT 1
      FROM expenses e
      WHERE (
          e.created_by_user_id = u.id
          OR EXISTS (SELECT 1 FROM expense_payers p WHERE p.expense_id = e.id AND p.user_id = u.id)
          OR EXISTS (SELECT 1 FROM expense_shares s WHERE s.expense_id = e.id AND s.user_id = u.id)
          OR EXISTS (
              SELECT 1 FROM expense_item_assignees ia
              JOIN expense_items i ON i.id = ia.item_id
              WHERE i.expense_id = e.id AND ia.user_id = u.id
          )
          OR EXISTS (SELECT 1 FROM expense_comments c WHERE c.expense_id = e.id AND c.user_id = u.id)
      )
        AND NOT (
            e.group_id = ANY(sqlc.arg('group_ids')::uuid[])
            OR e.id = ANY(sqlc.arg('expense_ids')::uuid[])
            OR e.conversion_id = ANY(sqlc.arg('conversion_ids')::uuid[])
        )
  )
  AND NOT EXISTS (
      SELECT 1 FROM groups g
      WHERE g.created_by_user_id = u.id
        AND NOT (g.id = ANY(sqlc.arg('group_ids')::uuid[]))
  )
  AND NOT EXISTS (
      SELECT 1 FROM recurring_schedules rs
      WHERE rs.created_by_user_id = u.id
        AND NOT (
            rs.template_expense_id = ANY(sqlc.arg('expense_ids')::uuid[])
            OR rs.template_expense_id IN (
                SELECT e.id FROM expenses e WHERE e.conversion_id = ANY(sqlc.arg('conversion_ids')::uuid[])
            )
        )
  )
  AND NOT EXISTS (
      SELECT 1 FROM currency_conversions cc
      WHERE cc.created_by_user_id = u.id
        AND NOT (cc.group_id = ANY(sqlc.arg('group_ids')::uuid[]) OR cc.id = ANY(sqlc.arg('conversion_ids')::uuid[]))
  )
ORDER BY u.id;

-- name: ListPlaceholdersWithOutsiderRows :many
-- Placeholders whose friendships or direct conversions name an outsider.
SELECT DISTINCT u.id
FROM users u
WHERE u.id = ANY(sqlc.arg('placeholder_ids')::uuid[])
  AND (
      EXISTS (
          SELECT 1 FROM friendships f
          WHERE (f.user_low_id = u.id OR f.user_high_id = u.id)
            AND (CASE WHEN f.user_low_id = u.id THEN f.user_high_id ELSE f.user_low_id END) <> sqlc.arg('user_id')::uuid
            AND (CASE WHEN f.user_low_id = u.id THEN f.user_high_id ELSE f.user_low_id END) <> ALL(sqlc.arg('placeholder_ids')::uuid[])
      )
      OR EXISTS (
          SELECT 1 FROM currency_conversions cc
          WHERE (cc.person_low_id = u.id OR cc.person_high_id = u.id)
            AND cc.id <> ALL(sqlc.arg('conversion_ids')::uuid[])
            AND (CASE WHEN cc.person_low_id = u.id THEN cc.person_high_id ELSE cc.person_low_id END) <> sqlc.arg('user_id')::uuid
            AND (CASE WHEN cc.person_low_id = u.id THEN cc.person_high_id ELSE cc.person_low_id END) <> ALL(sqlc.arg('placeholder_ids')::uuid[])
      )
  )
ORDER BY u.id;

-- name: DeleteGroupsForReset :many
WITH involved AS (
    SELECT gm.group_id, gm.user_id FROM group_members gm
    UNION
    SELECT e.group_id, e.created_by_user_id FROM expenses e WHERE e.group_id IS NOT NULL
    UNION
    SELECT e.group_id, p.user_id FROM expense_payers p JOIN expenses e ON e.id = p.expense_id WHERE e.group_id IS NOT NULL
    UNION
    SELECT e.group_id, s.user_id FROM expense_shares s JOIN expenses e ON e.id = s.expense_id WHERE e.group_id IS NOT NULL
    UNION
    SELECT e.group_id, ia.user_id
    FROM expense_item_assignees ia
    JOIN expense_items i ON i.id = ia.item_id
    JOIN expenses e ON e.id = i.expense_id
    WHERE e.group_id IS NOT NULL
    UNION
    SELECT e.group_id, c.user_id FROM expense_comments c JOIN expenses e ON e.id = c.expense_id WHERE e.group_id IS NOT NULL
    UNION
    SELECT g.id, g.created_by_user_id FROM groups g
    UNION
    SELECT e.group_id, rs.created_by_user_id
    FROM recurring_schedules rs
    JOIN expenses e ON e.id = rs.template_expense_id
    WHERE e.group_id IS NOT NULL
    UNION
    SELECT cc.group_id, cc.created_by_user_id FROM currency_conversions cc WHERE cc.group_id IS NOT NULL
)
DELETE FROM groups g
WHERE g.id = ANY(sqlc.arg('group_ids')::uuid[])
  AND EXISTS (
      SELECT 1 FROM group_members gm
      WHERE gm.group_id = g.id AND gm.user_id = sqlc.arg('user_id')::uuid
  )
  AND NOT EXISTS (
      SELECT 1
      FROM involved
      JOIN users u ON u.id = involved.user_id
      WHERE involved.group_id = g.id
        AND involved.user_id <> sqlc.arg('user_id')::uuid
        AND (
            u.created_by_user_id IS DISTINCT FROM sqlc.arg('user_id')::uuid
            OR u.deleted_at IS NOT NULL
            OR EXISTS (SELECT 1 FROM sign_in_identities si WHERE si.user_id = u.id)
        )
  )
RETURNING g.id;

-- name: DeleteDirectExpensesForReset :many
WITH named AS (
    SELECT p.expense_id, p.user_id FROM expense_payers p
    UNION
    SELECT s.expense_id, s.user_id FROM expense_shares s
    UNION
    SELECT i.expense_id, ia.user_id FROM expense_item_assignees ia JOIN expense_items i ON i.id = ia.item_id
    UNION
    SELECT c.expense_id, c.user_id FROM expense_comments c
    UNION
    SELECT e.id, e.created_by_user_id FROM expenses e
)
DELETE FROM expenses e
WHERE e.id = ANY(sqlc.arg('expense_ids')::uuid[])
  AND e.group_id IS NULL
  AND e.conversion_id IS NULL
  AND NOT EXISTS (
      SELECT 1
      FROM named
      JOIN users u ON u.id = named.user_id
      WHERE named.expense_id = e.id
        AND named.user_id <> sqlc.arg('user_id')::uuid
        AND (
            u.created_by_user_id IS DISTINCT FROM sqlc.arg('user_id')::uuid
            OR u.deleted_at IS NOT NULL
            OR EXISTS (SELECT 1 FROM sign_in_identities si WHERE si.user_id = u.id)
        )
  )
RETURNING e.id;

-- name: DeleteDirectConversionsForReset :many
DELETE FROM currency_conversions cc
WHERE cc.id = ANY(sqlc.arg('conversion_ids')::uuid[])
  AND cc.group_id IS NULL
  AND NOT EXISTS (
      SELECT 1
      FROM users u
      WHERE u.id IN (cc.person_low_id, cc.person_high_id)
        AND u.id <> sqlc.arg('user_id')::uuid
        AND (
            u.created_by_user_id IS DISTINCT FROM sqlc.arg('user_id')::uuid
            OR u.deleted_at IS NOT NULL
            OR EXISTS (SELECT 1 FROM sign_in_identities si WHERE si.user_id = u.id)
        )
  )
RETURNING cc.id;

-- name: ListReceiptPathsForReset :many
SELECT e.receipt_path
FROM expenses e
WHERE e.receipt_path IS NOT NULL
  AND (
      e.group_id = ANY(sqlc.arg('group_ids')::uuid[])
      OR e.id = ANY(sqlc.arg('expense_ids')::uuid[])
      OR e.conversion_id = ANY(sqlc.arg('conversion_ids')::uuid[])
  )
ORDER BY e.receipt_path;

-- name: DeleteAPIKeysForPerson :many
DELETE FROM api_keys k
WHERE k.user_id = sqlc.arg('user_id')::uuid
RETURNING k.id;

-- name: DeleteAgentRegistrationsForPerson :many
DELETE FROM agent_registrations r
WHERE r.claimed_by_user_id = sqlc.arg('user_id')::uuid
RETURNING r.id;

-- name: ListRemainingReferences :many
-- What a committed reset would leave behind, so it can refuse instead.
SELECT kind, total FROM (
    SELECT 'groups' AS kind, count(*) AS total
    FROM groups g
    WHERE g.created_by_user_id = sqlc.arg('user_id')::uuid
       OR EXISTS (SELECT 1 FROM group_members gm WHERE gm.group_id = g.id AND gm.user_id = sqlc.arg('user_id')::uuid)
    UNION ALL
    SELECT 'placeholders', count(*)
    FROM users u
    WHERE u.created_by_user_id = sqlc.arg('user_id')::uuid
      AND u.id <> sqlc.arg('user_id')::uuid
      AND u.deleted_at IS NULL
    UNION ALL
    SELECT 'expenses', count(*)
    FROM expenses e
    WHERE e.created_by_user_id = sqlc.arg('user_id')::uuid
       OR EXISTS (SELECT 1 FROM expense_payers p WHERE p.expense_id = e.id AND p.user_id = sqlc.arg('user_id')::uuid)
       OR EXISTS (SELECT 1 FROM expense_shares s WHERE s.expense_id = e.id AND s.user_id = sqlc.arg('user_id')::uuid)
       OR EXISTS (
           SELECT 1 FROM expense_item_assignees a
           JOIN expense_items i ON i.id = a.item_id
           WHERE i.expense_id = e.id AND a.user_id = sqlc.arg('user_id')::uuid
       )
       OR EXISTS (SELECT 1 FROM expense_comments c WHERE c.expense_id = e.id AND c.user_id = sqlc.arg('user_id')::uuid)
    UNION ALL
    SELECT 'currency_conversions', count(*)
    FROM currency_conversions cc
    WHERE cc.created_by_user_id = sqlc.arg('user_id')::uuid
       OR cc.person_low_id = sqlc.arg('user_id')::uuid
       OR cc.person_high_id = sqlc.arg('user_id')::uuid
    UNION ALL
    SELECT 'friendships', count(*)
    FROM friendships f
    WHERE f.user_low_id = sqlc.arg('user_id')::uuid OR f.user_high_id = sqlc.arg('user_id')::uuid
    UNION ALL
    SELECT 'recurring_schedules', count(*)
    FROM recurring_schedules rs
    WHERE rs.created_by_user_id = sqlc.arg('user_id')::uuid
    UNION ALL
    SELECT 'activities', count(*)
    FROM activities a
    WHERE a.actor_user_id = sqlc.arg('user_id')::uuid
       OR EXISTS (SELECT 1 FROM activity_recipients ar WHERE ar.activity_id = a.id AND ar.user_id = sqlc.arg('user_id')::uuid)
    UNION ALL
    SELECT 'api_keys', count(*)
    FROM api_keys k
    WHERE k.user_id = sqlc.arg('user_id')::uuid
    UNION ALL
    SELECT 'agent_registrations', count(*)
    FROM agent_registrations r
    WHERE r.claimed_by_user_id = sqlc.arg('user_id')::uuid
) remaining
WHERE total > 0
ORDER BY kind;

-- name: DeleteActivitiesForPeople :many
DELETE FROM activities a
WHERE a.actor_user_id = ANY(sqlc.arg('user_ids')::uuid[])
   OR EXISTS (
       SELECT 1 FROM activity_recipients ar
       WHERE ar.activity_id = a.id AND ar.user_id = ANY(sqlc.arg('user_ids')::uuid[])
   )
RETURNING a.id;

-- name: DeletePlaceholdersForReset :many
DELETE FROM users u
WHERE u.id = ANY(sqlc.arg('placeholder_ids')::uuid[])
  AND u.created_by_user_id = sqlc.arg('user_id')::uuid
  AND u.deleted_at IS NULL
  AND NOT EXISTS (SELECT 1 FROM sign_in_identities si WHERE si.user_id = u.id)
  AND NOT EXISTS (SELECT 1 FROM group_members gm WHERE gm.user_id = u.id)
  AND NOT EXISTS (
      SELECT 1
      FROM expenses e
      WHERE e.created_by_user_id = u.id
         OR EXISTS (SELECT 1 FROM expense_payers p WHERE p.expense_id = e.id AND p.user_id = u.id)
         OR EXISTS (SELECT 1 FROM expense_shares s WHERE s.expense_id = e.id AND s.user_id = u.id)
         OR EXISTS (
             SELECT 1 FROM expense_item_assignees ia
             JOIN expense_items i ON i.id = ia.item_id
             WHERE i.expense_id = e.id AND ia.user_id = u.id
         )
         OR EXISTS (SELECT 1 FROM expense_comments c WHERE c.expense_id = e.id AND c.user_id = u.id)
  )
  AND NOT EXISTS (SELECT 1 FROM groups g WHERE g.created_by_user_id = u.id)
  AND NOT EXISTS (SELECT 1 FROM recurring_schedules rs WHERE rs.created_by_user_id = u.id)
  AND NOT EXISTS (SELECT 1 FROM currency_conversions cc WHERE cc.created_by_user_id = u.id)
RETURNING u.id;
