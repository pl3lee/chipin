package expensetransport_test

import (
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/pl3lee/chipin/api/internal/api/expensetransport"
	domainexpense "github.com/pl3lee/chipin/api/internal/domain/expense"
	"github.com/stretchr/testify/require"
)

func TestUpdatedAtRoundTripsMicroseconds(t *testing.T) {
	t.Parallel()

	stamp := time.Date(2026, time.November, 20, 12, 0, 0, 123456000, time.UTC)
	body := expensetransport.NewExpense(domainexpense.Expense{
		ID:        uuid.MustParse("0195df03-b401-7000-8000-000000008020"),
		UpdatedAt: stamp,
	})

	parsed, err := time.Parse(time.RFC3339Nano, body.UpdatedAt)
	require.NoError(t, err)
	require.True(t, parsed.Equal(stamp), "%v != %v", parsed, stamp)
}
