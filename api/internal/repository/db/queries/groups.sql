-- name: CreateGroup :one
INSERT INTO groups (
    id, name, kind, default_currency, simplify_debts, invite_token,
    created_by_user_id, created_at, updated_at
) VALUES (
    sqlc.arg(id)::uuid,
    sqlc.arg(name)::text,
    sqlc.arg(kind)::text,
    sqlc.arg(default_currency)::text,
    sqlc.arg(simplify_debts)::boolean,
    sqlc.arg(invite_token)::text,
    sqlc.arg(created_by_user_id)::uuid,
    sqlc.arg(created_at),
    sqlc.arg(updated_at)
)
RETURNING id, name, kind, default_currency, simplify_debts, invite_token,
          created_by_user_id, archived_at, created_at, updated_at;

-- name: GetGroup :one
SELECT id, name, kind, default_currency, simplify_debts, invite_token,
       created_by_user_id, archived_at, created_at, updated_at
FROM groups
WHERE id = sqlc.arg(id)::uuid;

-- name: LockGroup :one
-- Serializes membership writes against an account deletion: the deletion holds
-- the same row while it decides whether the group is empty.
SELECT id FROM groups WHERE id = sqlc.arg(id)::uuid FOR UPDATE;

-- name: GetGroupByInviteToken :one
SELECT id, name, kind, default_currency, simplify_debts, invite_token,
       created_by_user_id, archived_at, created_at, updated_at
FROM groups
WHERE invite_token = sqlc.arg(invite_token)::text;

-- name: ListGroupsForUser :many
-- Most recently active first: latest non-deleted expense date, else created_at.
SELECT g.id, g.name, g.kind, g.default_currency, g.simplify_debts, g.invite_token,
       g.created_by_user_id, g.archived_at, g.created_at, g.updated_at
FROM groups g
JOIN group_members gm ON gm.group_id = g.id
    AND gm.user_id = sqlc.arg(user_id)::uuid
    AND gm.removed_at IS NULL
LEFT JOIN expenses e ON e.group_id = g.id AND e.deleted_at IS NULL
WHERE (sqlc.arg(include_archived)::boolean OR g.archived_at IS NULL)
GROUP BY g.id
ORDER BY COALESCE(MAX(e.expense_date), g.created_at::date) DESC, g.created_at DESC, g.id DESC;

-- name: ListGroupMembers :many
SELECT u.id, u.email, EXISTS (SELECT 1 FROM sign_in_identities si WHERE si.user_id = u.id) AS has_identity, u.name, u.avatar_url, u.default_currency,
       u.created_by_user_id, u.created_at, u.updated_at, u.deleted_at,
       gm.default_weight, gm.joined_at
FROM group_members gm
JOIN users u ON u.id = gm.user_id
WHERE gm.group_id = sqlc.arg(group_id)::uuid AND gm.removed_at IS NULL
ORDER BY lower(u.name), u.id;

-- name: ListGroupMemberIDs :many
SELECT user_id
FROM group_members
WHERE group_id = sqlc.arg(group_id)::uuid AND removed_at IS NULL;

-- name: LockGroupImportPeople :many
SELECT gm.user_id
FROM group_members gm
JOIN users u ON u.id = gm.user_id
WHERE gm.group_id = sqlc.arg(group_id)::uuid
  AND gm.user_id = ANY(sqlc.arg(person_ids)::uuid[])
  AND gm.removed_at IS NULL
  AND u.deleted_at IS NULL
ORDER BY gm.user_id
FOR SHARE OF gm;

-- name: CountGroupMembers :one
SELECT count(*)
FROM group_members
WHERE group_id = sqlc.arg(group_id)::uuid AND removed_at IS NULL;

-- name: IsGroupMember :one
SELECT EXISTS (
    SELECT 1
    FROM group_members
    WHERE group_id = sqlc.arg(group_id)::uuid
      AND user_id = sqlc.arg(user_id)::uuid
      AND removed_at IS NULL
);

-- name: AddGroupMember :one
INSERT INTO group_members (group_id, user_id, default_weight, joined_at)
VALUES (
    sqlc.arg(group_id)::uuid,
    sqlc.arg(user_id)::uuid,
    sqlc.narg('default_weight'),
    sqlc.arg(joined_at)
)
ON CONFLICT (group_id, user_id) DO UPDATE
SET removed_at = NULL,
    joined_at = EXCLUDED.joined_at,
    default_weight = EXCLUDED.default_weight
RETURNING group_id, user_id, default_weight, joined_at, removed_at;

-- name: RemoveGroupMember :execrows
UPDATE group_members
SET removed_at = sqlc.arg(removed_at)
WHERE group_id = sqlc.arg(group_id)::uuid
  AND user_id = sqlc.arg(user_id)::uuid
  AND removed_at IS NULL;

-- name: AddGroupFriendships :exec
-- Every pair of current members becomes friends.
INSERT INTO friendships (user_low_id, user_high_id)
SELECT LEAST(a.user_id, b.user_id), GREATEST(a.user_id, b.user_id)
FROM group_members a
JOIN group_members b ON b.group_id = a.group_id
    AND b.removed_at IS NULL
    AND b.user_id > a.user_id
WHERE a.group_id = sqlc.arg(group_id)::uuid AND a.removed_at IS NULL
ON CONFLICT DO NOTHING;

-- name: UpdateGroup :one
UPDATE groups
SET name = sqlc.arg(name)::text,
    kind = sqlc.arg(kind)::text,
    default_currency = sqlc.arg(default_currency)::text,
    simplify_debts = sqlc.arg(simplify_debts)::boolean,
    updated_at = sqlc.arg(updated_at)
WHERE id = sqlc.arg(id)::uuid
RETURNING id, name, kind, default_currency, simplify_debts, invite_token,
          created_by_user_id, archived_at, created_at, updated_at;

-- name: SetGroupArchivedAt :one
UPDATE groups
SET archived_at = sqlc.narg('archived_at'),
    updated_at = sqlc.arg(updated_at)
WHERE id = sqlc.arg(id)::uuid
RETURNING id, name, kind, default_currency, simplify_debts, invite_token,
          created_by_user_id, archived_at, created_at, updated_at;

-- name: RotateGroupInviteToken :one
UPDATE groups
SET invite_token = sqlc.arg(invite_token)::text,
    updated_at = sqlc.arg(updated_at)
WHERE id = sqlc.arg(id)::uuid
RETURNING id, name, kind, default_currency, simplify_debts, invite_token,
          created_by_user_id, archived_at, created_at, updated_at;

-- name: DeleteArchivedGroup :execrows
DELETE FROM groups
WHERE id = sqlc.arg(id)::uuid AND archived_at IS NOT NULL;

-- name: ClearGroupMemberWeights :exec
UPDATE group_members
SET default_weight = NULL
WHERE group_id = sqlc.arg(group_id)::uuid AND removed_at IS NULL;

-- name: SetGroupMemberWeight :exec
UPDATE group_members
SET default_weight = sqlc.arg(default_weight)
WHERE group_id = sqlc.arg(group_id)::uuid
  AND user_id = sqlc.arg(user_id)::uuid
  AND removed_at IS NULL;

-- name: ListNameOnlyPlaceholders :many
SELECT u.id, u.email, EXISTS (SELECT 1 FROM sign_in_identities si WHERE si.user_id = u.id) AS has_identity, u.name, u.avatar_url, u.default_currency,
       u.created_by_user_id, u.created_at, u.updated_at, u.deleted_at
FROM group_members gm
JOIN users u ON u.id = gm.user_id
WHERE gm.group_id = sqlc.arg(group_id)::uuid
  AND gm.removed_at IS NULL
  AND NOT EXISTS (SELECT 1 FROM sign_in_identities si WHERE si.user_id = u.id)
  AND u.email IS NULL
  AND u.deleted_at IS NULL
ORDER BY lower(u.name), u.id;

-- name: GetClaimablePlaceholder :one
SELECT u.id, u.email, EXISTS (SELECT 1 FROM sign_in_identities si WHERE si.user_id = u.id) AS has_identity, u.name, u.avatar_url, u.default_currency,
       u.created_by_user_id, u.created_at, u.updated_at, u.deleted_at
FROM users u
JOIN group_members gm ON gm.user_id = u.id
    AND gm.group_id = sqlc.arg(group_id)::uuid
    AND gm.removed_at IS NULL
WHERE u.id = sqlc.arg(person_id)::uuid
  AND NOT EXISTS (SELECT 1 FROM sign_in_identities si WHERE si.user_id = u.id)
  AND u.email IS NULL
  AND u.deleted_at IS NULL;

-- name: CountClaimExpenseOverlaps :one
-- An expense that mentions both the claimer and the placeholder cannot be
-- re-pointed without merging two rows for the same person.
SELECT count(*)
FROM (
    SELECT expense_id FROM expense_payers WHERE user_id = sqlc.arg(placeholder_id)::uuid
    UNION
    SELECT expense_id FROM expense_shares WHERE user_id = sqlc.arg(placeholder_id)::uuid
    UNION
    SELECT ei.expense_id
    FROM expense_item_assignees a
    JOIN expense_items ei ON ei.id = a.item_id
    WHERE a.user_id = sqlc.arg(placeholder_id)::uuid
) placeholder_expenses
JOIN (
    SELECT expense_id FROM expense_payers WHERE user_id = sqlc.arg(claimer_id)::uuid
    UNION
    SELECT expense_id FROM expense_shares WHERE user_id = sqlc.arg(claimer_id)::uuid
    UNION
    SELECT ei.expense_id
    FROM expense_item_assignees a
    JOIN expense_items ei ON ei.id = a.item_id
    WHERE a.user_id = sqlc.arg(claimer_id)::uuid
) claimer_expenses ON claimer_expenses.expense_id = placeholder_expenses.expense_id;

-- name: ReactivateClaimedGroupMemberships :exec
-- A claimer who once left the group keeps a removed membership row. Reactivating
-- it makes the claim keep them an active member instead of leaving them removed;
-- MoveGroupMemberships then drops the placeholder's duplicate row.
UPDATE group_members claimer
SET removed_at = NULL
WHERE claimer.user_id = sqlc.arg(claimer_id)::uuid
  AND claimer.removed_at IS NOT NULL
  AND EXISTS (
      SELECT 1
      FROM group_members placeholder
      WHERE placeholder.group_id = claimer.group_id
        AND placeholder.user_id = sqlc.arg(placeholder_id)::uuid
        AND placeholder.removed_at IS NULL
  );

-- name: MoveGroupMemberships :exec
-- Duplicate rows are dropped before the update so the merge never violates the
-- (group_id, user_id) primary key.
DELETE FROM group_members gm
WHERE gm.user_id = sqlc.arg(placeholder_id)::uuid
  AND EXISTS (
      SELECT 1
      FROM group_members existing
      WHERE existing.group_id = gm.group_id
        AND existing.user_id = sqlc.arg(claimer_id)::uuid
  );

-- name: ReassignGroupMemberships :exec
UPDATE group_members
SET user_id = sqlc.arg(claimer_id)::uuid
WHERE user_id = sqlc.arg(placeholder_id)::uuid;

-- name: CopyPlaceholderFriendships :exec
INSERT INTO friendships (user_low_id, user_high_id)
SELECT DISTINCT
    LEAST(pair.left_id, pair.right_id),
    GREATEST(pair.left_id, pair.right_id)
FROM (
    SELECT
        CASE
            WHEN f.user_low_id = sqlc.arg(placeholder_id)::uuid THEN sqlc.arg(claimer_id)::uuid
            ELSE f.user_low_id
        END AS left_id,
        CASE
            WHEN f.user_high_id = sqlc.arg(placeholder_id)::uuid THEN sqlc.arg(claimer_id)::uuid
            ELSE f.user_high_id
        END AS right_id
    FROM friendships f
    WHERE f.user_low_id = sqlc.arg(placeholder_id)::uuid
       OR f.user_high_id = sqlc.arg(placeholder_id)::uuid
) pair
WHERE pair.left_id <> pair.right_id
ON CONFLICT DO NOTHING;

-- name: ReassignActivitySubjectPeople :exec
-- A claim deletes the placeholder row, so every activity that names it has to
-- name the claimer instead: the feed reads the subject name from users.
UPDATE activities
SET payload = jsonb_set(
    payload,
    '{subject_person_id}',
    to_jsonb(sqlc.arg(claimer_id)::text)
)
WHERE payload ->> 'subject_person_id' = sqlc.arg(placeholder_id)::text;

-- name: DeletePlaceholderFriendships :exec
DELETE FROM friendships
WHERE user_low_id = sqlc.arg(placeholder_id)::uuid
   OR user_high_id = sqlc.arg(placeholder_id)::uuid;

-- name: ReassignExpensePayers :exec
UPDATE expense_payers
SET user_id = sqlc.arg(claimer_id)::uuid
WHERE user_id = sqlc.arg(placeholder_id)::uuid;

-- name: ReassignExpenseShares :exec
UPDATE expense_shares
SET user_id = sqlc.arg(claimer_id)::uuid
WHERE user_id = sqlc.arg(placeholder_id)::uuid;

-- name: ReassignExpenseItemAssignees :exec
UPDATE expense_item_assignees
SET user_id = sqlc.arg(claimer_id)::uuid
WHERE user_id = sqlc.arg(placeholder_id)::uuid;

-- name: ReassignExpenseComments :exec
UPDATE expense_comments
SET user_id = sqlc.arg(claimer_id)::uuid
WHERE user_id = sqlc.arg(placeholder_id)::uuid;

-- name: MoveActivityRecipients :exec
DELETE FROM activity_recipients ar
WHERE ar.user_id = sqlc.arg(placeholder_id)::uuid
  AND EXISTS (
      SELECT 1
      FROM activity_recipients existing
      WHERE existing.activity_id = ar.activity_id
        AND existing.user_id = sqlc.arg(claimer_id)::uuid
  );

-- name: ReassignActivityRecipients :exec
UPDATE activity_recipients
SET user_id = sqlc.arg(claimer_id)::uuid
WHERE user_id = sqlc.arg(placeholder_id)::uuid;

-- name: ReassignActivityActors :exec
UPDATE activities
SET actor_user_id = sqlc.arg(claimer_id)::uuid
WHERE actor_user_id = sqlc.arg(placeholder_id)::uuid;

-- name: ReassignCreatedPeople :exec
UPDATE users
SET created_by_user_id = sqlc.arg(claimer_id)::uuid
WHERE created_by_user_id = sqlc.arg(placeholder_id)::uuid;

-- name: DeletePlaceholderUser :execrows
DELETE FROM users
WHERE id = sqlc.arg(id)::uuid AND NOT EXISTS (SELECT 1 FROM sign_in_identities si WHERE si.user_id = users.id) AND deleted_at IS NULL;
