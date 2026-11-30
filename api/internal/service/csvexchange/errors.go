package csvexchange

import (
	"errors"
	"fmt"
)

var (
	ErrInvalidRow      = errors.New("invalid row")
	ErrInvalidMapping  = errors.New("invalid mapping")
	ErrPersonNotMember = errors.New("person is not a current group member")
	ErrPersonDeleted   = errors.New("person deleted their account")
	ErrNothingToExport = errors.New("there are no expenses to export")
)

// RowError names the line of the file that cannot be reconstructed and unwraps
// to ErrInvalidRow.
type RowError struct {
	Line   int
	Reason string
}

func (e *RowError) Error() string {
	return fmt.Sprintf("line %d: %s", e.Line, e.Reason)
}

func (e *RowError) Is(target error) bool {
	return target == ErrInvalidRow
}
