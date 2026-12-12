package people

import (
	domainperson "github.com/pl3lee/chipin/api/internal/domain/person"
)

type BalanceNotSettledError struct {
	Detail string
}

func (e *BalanceNotSettledError) Error() string {
	return e.Detail
}

// Unwrap keeps errors.Is(err, domainperson.ErrBalanceNotSettled) working.
func (e *BalanceNotSettledError) Unwrap() error {
	return domainperson.ErrBalanceNotSettled
}
