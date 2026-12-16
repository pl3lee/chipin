package block

import (
	"context"
	"errors"
	"fmt"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	domainblock "github.com/pl3lee/chipin/api/internal/domain/block"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
)

type BlockServiceImpl struct{ repository BlockRepository }

func NewBlockService(repository BlockRepository) *BlockServiceImpl {
	return &BlockServiceImpl{repository: repository}
}

type ListInput struct{ BlockerID uuid.UUID }
type ListOutput struct{ Blocked []domainuser.User }
type BlockInput struct{ BlockerID, PersonID uuid.UUID }

func (s *BlockServiceImpl) List(ctx context.Context, in ListInput) (ListOutput, error) {
	people, e := s.repository.List(ctx, in.BlockerID)
	if e != nil {
		return ListOutput{}, fmt.Errorf("list blocks: %w", e)
	}
	return ListOutput{Blocked: people}, nil
}
func (s *BlockServiceImpl) Block(ctx context.Context, in BlockInput) error {
	if in.BlockerID == in.PersonID {
		return domainblock.ErrCannotBlock
	}
	person, e := s.repository.Person(ctx, in.PersonID)
	if errors.Is(e, pgx.ErrNoRows) {
		return domainblock.ErrNotFound
	}
	if e != nil {
		return fmt.Errorf("load block target: %w", e)
	}
	if person.IsPlaceholder() || person.IsDeleted() {
		return domainblock.ErrCannotBlock
	}
	known, e := s.repository.Known(ctx, in.BlockerID, in.PersonID)
	if e != nil {
		return fmt.Errorf("check block target: %w", e)
	}
	if !known {
		return domainblock.ErrNotFound
	}
	if e = s.repository.Create(ctx, in.BlockerID, in.PersonID); e != nil {
		return fmt.Errorf("block person: %w", e)
	}
	return nil
}
func (s *BlockServiceImpl) Unblock(ctx context.Context, in BlockInput) error {
	if e := s.repository.Delete(ctx, in.BlockerID, in.PersonID); e != nil && !errors.Is(e, domainblock.ErrNotFound) {
		return fmt.Errorf("unblock person: %w", e)
	}
	return nil
}
