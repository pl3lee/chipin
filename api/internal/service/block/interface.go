package block

import (
	"context"
	"github.com/google/uuid"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
)

type BlockRepository interface {
	Create(context.Context, uuid.UUID, uuid.UUID) error
	Delete(context.Context, uuid.UUID, uuid.UUID) error
	Known(context.Context, uuid.UUID, uuid.UUID) (bool, error)
	Person(context.Context, uuid.UUID) (domainuser.User, error)
	List(context.Context, uuid.UUID) ([]domainuser.User, error)
}
