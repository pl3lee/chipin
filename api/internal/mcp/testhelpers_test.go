package mcp

import (
	"context"
	"testing"

	"github.com/google/uuid"
	sdk "github.com/modelcontextprotocol/go-sdk/mcp"
	domainoauth "github.com/pl3lee/chipin/api/internal/domain/oauth"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	"github.com/stretchr/testify/require"
)

var (
	testActorID     = uuid.MustParse("0195df03-b401-7000-8000-0000000a0001")
	testSamID       = uuid.MustParse("0195df03-b401-7000-8000-0000000a0002")
	testJoID        = uuid.MustParse("0195df03-b401-7000-8000-0000000a0003")
	testGrandmaID   = uuid.MustParse("0195df03-b401-7000-8000-0000000a0004")
	testGroupID     = uuid.MustParse("0195df03-b401-7000-8000-0000000b0001")
	testExpenseID   = uuid.MustParse("0195df03-b401-7000-8000-0000000c0001")
	testPastaItemID = uuid.MustParse("0195df03-b401-7000-8000-0000000c0002")
	testWineItemID  = uuid.MustParse("0195df03-b401-7000-8000-0000000c0003")
)

func testActor() domainuser.User {
	return domainuser.User{
		ID:              testActorID,
		HasIdentity:     true,
		Email:           "alex@example.com",
		Name:            "Alex Rivera",
		DefaultCurrency: "USD",
	}
}

func testSam() domainuser.User {
	return domainuser.User{
		ID:              testSamID,
		HasIdentity:     true,
		Email:           "sam@example.com",
		Name:            "Sam Chen",
		DefaultCurrency: "USD",
	}
}

func testJo() domainuser.User {
	return domainuser.User{
		ID:              testJoID,
		HasIdentity:     true,
		Email:           "jo@example.com",
		Name:            "Jo Park",
		DefaultCurrency: "USD",
	}
}

func testGrandma() domainuser.User {
	return domainuser.User{ID: testGrandmaID, Name: "Grandma", DefaultCurrency: "USD"}
}

type mocks struct {
	people   *PeopleServiceMock
	groups   *GroupServiceMock
	balances *BalanceServiceMock
	expenses *ExpenseServiceMock
	payments *PaymentServiceMock
	activity *ActivityServiceMock
}

func newMocks(t *testing.T) *mocks {
	t.Helper()

	return &mocks{
		people:   NewPeopleServiceMock(t),
		groups:   NewGroupServiceMock(t),
		balances: NewBalanceServiceMock(t),
		expenses: NewExpenseServiceMock(t),
		payments: NewPaymentServiceMock(t),
		activity: NewActivityServiceMock(t),
	}
}

func (m *mocks) toolset() *toolset {
	return &toolset{services: Services{
		People:   m.people,
		Groups:   m.groups,
		Balances: m.balances,
		Expenses: m.expenses,
		Payments: m.payments,
		Activity: m.activity,
	}}
}

// ctx is an MCP request approved with both scopes, which is what a test of the
// tools themselves wants; scope refusals build their own principal.
func (m *mocks) ctx() context.Context {
	return WithPrincipal(context.Background(), Principal{User: testActor(), Scopes: domainoauth.AllScopes()})
}

func emailPtr(email string) *string {
	return &email
}

func textOf(t *testing.T, result *sdk.CallToolResult) string {
	t.Helper()
	require.Len(t, result.Content, 1)
	text, ok := result.Content[0].(*sdk.TextContent)
	require.True(t, ok)

	return text.Text
}

func (m *mocks) call(t *testing.T) *call {
	t.Helper()

	caller, err := m.toolset().newCall(m.ctx())
	require.NoError(t, err)

	return caller
}
