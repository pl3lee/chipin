package people

import (
	"context"
	"github.com/google/uuid"
)

type blockCheckerFunc func(context.Context, uuid.UUID, uuid.UUID) (bool, error)

func (f blockCheckerFunc) IsBlocked(c context.Context, a, b uuid.UUID) (bool, error) {
	return f(c, a, b)
}
