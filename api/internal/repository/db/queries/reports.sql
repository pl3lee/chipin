-- name: GetReportCommentExpenseID :one
SELECT expense_id FROM expense_comments WHERE id=$1 AND deleted_at IS NULL;

-- name: GetReportCommentSnapshot :one
SELECT c.user_id AS reported_person_id, c.body AS snapshot
FROM expense_comments c
WHERE c.id = $1 AND c.deleted_at IS NULL;

-- name: GetReportExpenseSnapshot :one
SELECT NULL::uuid AS reported_person_id, jsonb_build_object('description', e.description, 'notes', e.notes, 'items', COALESCE((SELECT jsonb_agg(i.name ORDER BY i.position) FROM expense_items i WHERE i.expense_id=e.id), '[]'::jsonb), 'has_receipt', e.receipt_path IS NOT NULL)::text AS snapshot
FROM expenses e WHERE e.id=$1;

-- name: GetReportPersonSnapshot :one
SELECT u.id AS reported_person_id, jsonb_build_object('name',u.name,'email',u.email)::text AS snapshot FROM users u WHERE u.id=$1 AND u.deleted_at IS NULL;

-- name: GetReportGroupSnapshot :one
SELECT NULL::uuid AS reported_person_id, jsonb_build_object('name',g.name)::text AS snapshot FROM groups g JOIN group_members m ON m.group_id=g.id WHERE g.id=$1 AND m.user_id=$2 AND m.removed_at IS NULL;

-- name: CreateContentReport :one
INSERT INTO content_reports (id,reporter_id,kind,target_id,reported_person_id,reason,details,snapshot) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id,created_at;
