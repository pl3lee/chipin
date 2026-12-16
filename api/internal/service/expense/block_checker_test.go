package expense_test

import (
	"context"
	"github.com/google/uuid"
)

type allowBlockChecker struct{}

func (allowBlockChecker) IsBlocked(context.Context, uuid.UUID, uuid.UUID) (bool, error) {
	return false, nil
}
