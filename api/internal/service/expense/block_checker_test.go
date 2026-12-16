package expense_test

import (
	"context"
	"github.com/google/uuid"
)

type allowBlockChecker struct{}

func (allowBlockChecker) BlockedPairsAmong(context.Context, []uuid.UUID) ([][2]uuid.UUID, error) {
	return nil, nil
}
