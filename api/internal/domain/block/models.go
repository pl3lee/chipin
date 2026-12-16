package block

import (
	"github.com/google/uuid"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	"time"
)

type Block struct {
	BlockerID uuid.UUID
	BlockedID uuid.UUID
	CreatedAt time.Time
}
type Listed struct{ People []domainuser.User }
