package block

import (
	"context"
	"errors"
	"fmt"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	domainblock "github.com/pl3lee/chipin/api/internal/domain/block"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	sqlc "github.com/pl3lee/chipin/api/internal/repository/db/sqlc"
)

type BlockRepositoryImpl struct{ queries *sqlc.Queries }

func NewBlockRepository(q *sqlc.Queries) *BlockRepositoryImpl {
	return &BlockRepositoryImpl{queries: q}
}
func (r *BlockRepositoryImpl) Create(ctx context.Context, a, b uuid.UUID) error {
	return r.queries.CreateBlock(ctx, sqlc.CreateBlockParams{BlockerID: pgUUID(a), BlockedID: pgUUID(b)})
}
func (r *BlockRepositoryImpl) Delete(ctx context.Context, a, b uuid.UUID) error {
	return r.queries.DeleteBlock(ctx, sqlc.DeleteBlockParams{BlockerID: pgUUID(a), BlockedID: pgUUID(b)})
}
func (r *BlockRepositoryImpl) Known(ctx context.Context, a, b uuid.UUID) (bool, error) {
	v, e := r.queries.IsKnownPerson(ctx, sqlc.IsKnownPersonParams{UserID: pgUUID(a), PersonID: pgUUID(b)})
	if e != nil {
		return false, fmt.Errorf("check known person: %w", e)
	}
	return v, nil
}
func (r *BlockRepositoryImpl) IsBlocked(ctx context.Context, a, b uuid.UUID) (bool, error) {
	return r.queries.HasBlockEitherDirection(ctx, sqlc.HasBlockEitherDirectionParams{BlockerID: pgUUID(a), BlockedID: pgUUID(b)})
}
func (r *BlockRepositoryImpl) BlockedPairsAmong(ctx context.Context, ids []uuid.UUID) ([][2]uuid.UUID, error) {
	queryIDs := make([]pgtype.UUID, len(ids))
	for i, id := range ids {
		queryIDs[i] = pgUUID(id)
	}
	rows, err := r.queries.ListBlockedPairsAmong(ctx, queryIDs)
	if err != nil {
		return nil, fmt.Errorf("list blocked pairs: %w", err)
	}
	pairs := make([][2]uuid.UUID, 0, len(rows))
	for _, row := range rows {
		pairs = append(pairs, [2]uuid.UUID{uuid.UUID(row.BlockerID.Bytes), uuid.UUID(row.BlockedID.Bytes)})
	}
	return pairs, nil
}
func (r *BlockRepositoryImpl) Person(ctx context.Context, id uuid.UUID) (domainuser.User, error) {
	u, e := r.queries.GetUserByID(ctx, pgUUID(id))
	if e != nil {
		if errors.Is(e, pgx.ErrNoRows) {
			return domainuser.User{}, domainblock.ErrNotFound
		}
		return domainuser.User{}, e
	}
	return userFrom(u.ID, u.Email, u.HasIdentity, u.Name, u.AvatarUrl, u.DefaultCurrency, u.CreatedAt, u.UpdatedAt, u.DeletedAt), nil
}
func (r *BlockRepositoryImpl) List(ctx context.Context, id uuid.UUID) ([]domainuser.User, error) {
	rows, e := r.queries.ListBlockedPeople(ctx, pgUUID(id))
	if e != nil {
		return nil, fmt.Errorf("list blocked people: %w", e)
	}
	out := make([]domainuser.User, 0, len(rows))
	for _, u := range rows {
		out = append(out, userFrom(u.ID, u.Email, u.HasIdentity, u.Name, u.AvatarUrl, u.DefaultCurrency, u.CreatedAt, u.UpdatedAt, u.DeletedAt))
	}
	return out, nil
}
func userFrom(id pgtype.UUID, email pgtype.Text, hasIdentity bool, name, avatar, currency string, created, updated pgtype.Timestamptz, deleted pgtype.Timestamptz) domainuser.User {
	return domainuser.User{ID: uuid.UUID(id.Bytes), Email: email.String, HasIdentity: hasIdentity, Name: name, AvatarURL: avatar, DefaultCurrency: currency, CreatedAt: created.Time, UpdatedAt: updated.Time, DeletedAt: deleted.Time}
}
func pgUUID(v uuid.UUID) pgtype.UUID { return pgtype.UUID{Bytes: v, Valid: true} }
