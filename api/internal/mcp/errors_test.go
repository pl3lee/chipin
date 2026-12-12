package mcp

import (
	"context"
	"fmt"
	"log/slog"
	"strings"
	"sync"
	"testing"

	sdk "github.com/modelcontextprotocol/go-sdk/mcp"
	domainexpense "github.com/pl3lee/chipin/api/internal/domain/expense"
	domainfx "github.com/pl3lee/chipin/api/internal/domain/fx"
	domainoauth "github.com/pl3lee/chipin/api/internal/domain/oauth"
	balanceservice "github.com/pl3lee/chipin/api/internal/service/balance"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"
)

type captureHandler struct {
	mu      sync.Mutex
	records []slog.Record
}

func (h *captureHandler) Enabled(_ context.Context, _ slog.Level) bool { return true }

func (h *captureHandler) Handle(_ context.Context, record slog.Record) error {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.records = append(h.records, record.Clone())
	return nil
}

func (h *captureHandler) WithAttrs(_ []slog.Attr) slog.Handler { return h }
func (h *captureHandler) WithGroup(_ string) slog.Handler      { return h }

func (h *captureHandler) find(message string) (slog.Record, bool) {
	h.mu.Lock()
	defer h.mu.Unlock()
	for _, record := range h.records {
		if record.Message == message {
			return record, true
		}
	}
	return slog.Record{}, false
}

func callToolOverTransport(t *testing.T, services Services, name string, args map[string]any) *sdk.CallToolResult {
	t.Helper()

	server := NewServer(services)
	client := sdk.NewClient(&sdk.Implementation{Name: "test", Version: "0.0.1"}, nil)
	ct, st := sdk.NewInMemoryTransports()
	ctx := WithPrincipal(context.Background(), Principal{User: testActor(), Scopes: domainoauth.AllScopes()})
	serverSession, err := server.Connect(ctx, st, nil)
	require.NoError(t, err)
	t.Cleanup(func() { _ = serverSession.Close() })
	clientSession, err := client.Connect(context.Background(), ct, nil)
	require.NoError(t, err)
	t.Cleanup(func() { _ = clientSession.Close() })

	result, err := clientSession.CallTool(context.Background(), &sdk.CallToolParams{Name: name, Arguments: args})
	require.NoError(t, err)
	return result
}

func TestToolInternalErrorIsGenericAndLogged(t *testing.T) {
	handler := &captureHandler{}
	previous := slog.Default()
	slog.SetDefault(slog.New(handler))
	t.Cleanup(func() { slog.SetDefault(previous) })

	balances := NewBalanceServiceMock(t)
	balances.EXPECT().GetBalances(mock.Anything, mock.Anything).
		Return(balanceservice.BalancesOutput{}, fmt.Errorf("get balances: pq: password authentication failed for user chipin"))
	result := callToolOverTransport(t, Services{Balances: balances}, "get_balances", map[string]any{})

	require.True(t, result.IsError)
	require.Equal(t, "internal error", textOf(t, result))
	record, ok := handler.find("internal error")
	require.True(t, ok, "expected an internal error log record")
	var logged string
	record.Attrs(func(attr slog.Attr) bool {
		if attr.Key == "error" {
			logged = attr.Value.String()
		}
		return true
	})
	require.Contains(t, logged, "password authentication failed")
}

func TestToolDomainErrorKeepsMessage(t *testing.T) {
	expenses := NewExpenseServiceMock(t)
	expenses.EXPECT().GetExpense(mock.Anything, mock.Anything).
		Return(domainexpense.Expense{}, fmt.Errorf("get expense: %w", domainexpense.ErrExpenseNotFound))
	result := callToolOverTransport(t, Services{Expenses: expenses}, "get_expense", map[string]any{"expense_id": testExpenseID.String()})

	require.True(t, result.IsError)
	require.Equal(t, "get expense: expense not found", textOf(t, result))
}

func TestToolBadArgumentKeepsMessage(t *testing.T) {
	result := callToolOverTransport(t, Services{}, "get_expense", map[string]any{"expense_id": "nope"})

	require.True(t, result.IsError)
	require.True(t, strings.HasPrefix(textOf(t, result), "expense_id \"nope\" is not an expense id"))
}

func TestToolUnconfiguredPeopleServiceIsInternalError(t *testing.T) {
	handler := &captureHandler{}
	previous := slog.Default()
	slog.SetDefault(slog.New(handler))
	t.Cleanup(func() { slog.SetDefault(previous) })

	result := callToolOverTransport(t, Services{}, "explain_balance", map[string]any{"person": "Sam Chen"})

	require.True(t, result.IsError)
	require.Equal(t, "internal error", textOf(t, result))
	record, ok := handler.find("internal error")
	require.True(t, ok, "expected an internal error log record")
	var logged string
	record.Attrs(func(attr slog.Attr) bool {
		if attr.Key == "error" {
			logged = attr.Value.String()
		}
		return true
	})
	require.Contains(t, logged, "people service is not configured")
}

func TestToolRatesUnavailableReturnsFixedSentenceAndLogsCause(t *testing.T) {
	handler := &captureHandler{}
	previous := slog.Default()
	slog.SetDefault(slog.New(handler))
	t.Cleanup(func() { slog.SetDefault(previous) })

	balances := NewBalanceServiceMock(t)
	balances.EXPECT().GetBalances(mock.Anything, mock.Anything).
		Return(balanceservice.BalancesOutput{}, fmt.Errorf("fetch fx rates: %w: %v", domainfx.ErrRatesUnavailable, fmt.Errorf("dial tcp 10.0.0.8:443: connect: connection refused")))
	result := callToolOverTransport(t, Services{Balances: balances}, "get_balances", map[string]any{})

	require.True(t, result.IsError)
	require.Equal(t, "Exchange rates are unavailable right now. Try again later.", textOf(t, result))
	record, ok := handler.find("internal error")
	require.True(t, ok, "expected an internal error log record")
	var logged string
	record.Attrs(func(attr slog.Attr) bool {
		if attr.Key == "error" {
			logged = attr.Value.String()
		}
		return true
	})
	require.Contains(t, logged, "connection refused")
	require.Contains(t, logged, "get_balances")
}
