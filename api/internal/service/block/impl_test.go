package block

import (
	"context"
	"github.com/google/uuid"
	domainblock "github.com/pl3lee/chipin/api/internal/domain/block"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	"github.com/stretchr/testify/require"
	"testing"
)

func TestBlockRules(t *testing.T) {
	ctx := context.Background()
	caller, target := uuid.New(), uuid.New()
	repo := NewBlockRepositoryMock(t)
	svc := NewBlockService(repo)
	repo.On("Person", ctx, target).Return(domainuser.User{ID: target, HasIdentity: true}, nil)
	repo.On("Known", ctx, caller, target).Return(false, nil)
	err := svc.Block(ctx, BlockInput{BlockerID: caller, PersonID: target})
	require.ErrorIs(t, err, domainblock.ErrNotFound)
	repo2 := NewBlockRepositoryMock(t)
	svc2 := NewBlockService(repo2)
	err = svc2.Block(ctx, BlockInput{BlockerID: caller, PersonID: caller})
	require.ErrorIs(t, err, domainblock.ErrCannotBlock)
	repo3 := NewBlockRepositoryMock(t)
	repo3.On("Person", ctx, target).Return(domainuser.User{ID: target}, nil)
	err = NewBlockService(repo3).Block(ctx, BlockInput{BlockerID: caller, PersonID: target})
	require.ErrorIs(t, err, domainblock.ErrCannotBlock)
}
