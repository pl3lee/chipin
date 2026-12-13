package expensetransport_test

import (
	"strings"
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
		CreatedAt: stamp,
		UpdatedAt: stamp,
	})

	require.Equal(t, body.CreatedAt, body.UpdatedAt)
	for _, serialized := range []string{body.CreatedAt, body.UpdatedAt} {
		parsed, err := time.Parse(time.RFC3339Nano, serialized)
		require.NoError(t, err)
		require.True(t, parsed.Equal(stamp), "%v != %v", parsed, stamp)
	}
}

func TestReceiptURLVersionsTheStoredFile(t *testing.T) {
	t.Parallel()

	id := uuid.MustParse("0195df03-b401-7000-8000-000000008021")
	receipt := func(path string, updatedAt time.Time) string {
		body := expensetransport.NewExpense(domainexpense.Expense{
			ID:          id,
			ReceiptPath: path,
			UpdatedAt:   updatedAt,
		})
		require.NotNil(t, body.ReceiptURL)
		require.True(t, strings.HasPrefix(*body.ReceiptURL, "/v1/expenses/"+id.String()+"/receipt?v="), *body.ReceiptURL)

		return strings.TrimPrefix(*body.ReceiptURL, "/v1/expenses/"+id.String()+"/receipt?v=")
	}
	first := time.Date(2026, time.November, 20, 12, 0, 0, 0, time.UTC)

	version := receipt(id.String()+"-a.png", first)
	require.Regexp(t, "^[0-9a-f]{64}$", version)
	require.NotContains(t, version, "-a.png")
	require.NotContains(t, version, id.String())
	require.Equal(t, version, receipt(id.String()+"-a.png", first.Add(time.Hour)), "the expense version must not move the receipt URL")
	require.NotEqual(t, version, receipt(id.String()+"-b.png", first))
}
