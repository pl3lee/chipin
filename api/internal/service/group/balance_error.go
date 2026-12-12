package group

import (
	domaingroup "github.com/pl3lee/chipin/api/internal/domain/group"
)

type BalanceNotSettledError struct {
	Detail string
}

func (e *BalanceNotSettledError) Error() string {
	return e.Detail
}

// Unwrap keeps errors.Is(err, domaingroup.ErrBalanceNotSettled) working.
func (e *BalanceNotSettledError) Unwrap() error {
	return domaingroup.ErrBalanceNotSettled
}
