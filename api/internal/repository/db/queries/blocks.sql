-- name: CreateBlock :exec
INSERT INTO blocks(blocker_id,blocked_id) VALUES($1,$2) ON CONFLICT(blocker_id,blocked_id) DO NOTHING;

-- name: DeleteBlock :exec
DELETE FROM blocks WHERE blocker_id=$1 AND blocked_id=$2;

-- name: ListBlockedPeople :many
SELECT u.id,u.email,(EXISTS(SELECT 1 FROM sign_in_identities i WHERE i.user_id=u.id)) AS has_identity,u.name,u.avatar_url,u.default_currency,u.created_by_user_id,u.created_at,u.updated_at,u.deleted_at
FROM blocks b JOIN users u ON u.id=b.blocked_id WHERE b.blocker_id=$1 ORDER BY lower(u.name),u.id;

-- name: HasBlockEitherDirection :one
SELECT EXISTS(SELECT 1 FROM blocks b JOIN users blocker ON blocker.id=b.blocker_id JOIN users blocked ON blocked.id=b.blocked_id WHERE blocker.deleted_at IS NULL AND blocked.deleted_at IS NULL AND ((b.blocker_id=$1 AND b.blocked_id=$2) OR (b.blocker_id=$2 AND b.blocked_id=$1)));

-- name: ListBlockedPairsAmong :many
SELECT b.blocker_id, b.blocked_id
FROM blocks b
JOIN users blocker ON blocker.id=b.blocker_id
JOIN users blocked ON blocked.id=b.blocked_id
WHERE b.blocker_id = ANY(sqlc.arg(ids)::uuid[])
  AND b.blocked_id = ANY(sqlc.arg(ids)::uuid[])
  AND blocker.deleted_at IS NULL
  AND blocked.deleted_at IS NULL;

-- name: DeleteBlocksByBlocker :exec
DELETE FROM blocks WHERE blocker_id=$1;
