//go:build integration
// +build integration

package mcp_test

import (
	"context"
	"encoding/json"
	domainanalytics "github.com/pl3lee/chipin/api/internal/domain/analytics"
	"io"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"
	"time"

	miniredis "github.com/alicebob/miniredis/v2"
	"github.com/google/uuid"
	sdk "github.com/modelcontextprotocol/go-sdk/mcp"
	"github.com/stretchr/testify/require"

	"github.com/pl3lee/chipin/api/internal/api"
	"github.com/pl3lee/chipin/api/internal/config"
	"github.com/pl3lee/chipin/api/internal/domain/money"
	domainoauth "github.com/pl3lee/chipin/api/internal/domain/oauth"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	clientdocumentgateway "github.com/pl3lee/chipin/api/internal/gateway/clientdocument"
	fxgateway "github.com/pl3lee/chipin/api/internal/gateway/fx"
	receiptstore "github.com/pl3lee/chipin/api/internal/gateway/receiptstore"
	mcpserver "github.com/pl3lee/chipin/api/internal/mcp"
	activityrepo "github.com/pl3lee/chipin/api/internal/repository/activity"
	repositorydb "github.com/pl3lee/chipin/api/internal/repository/db"
	sqlc "github.com/pl3lee/chipin/api/internal/repository/db/sqlc"
	expenserepo "github.com/pl3lee/chipin/api/internal/repository/expense"
	grouprepo "github.com/pl3lee/chipin/api/internal/repository/group"
	identityrepo "github.com/pl3lee/chipin/api/internal/repository/identity"
	ledgerentriesrepo "github.com/pl3lee/chipin/api/internal/repository/ledgerentries"
	oauthrepo "github.com/pl3lee/chipin/api/internal/repository/oauth"
	peoplerepo "github.com/pl3lee/chipin/api/internal/repository/people"
	recurringrepo "github.com/pl3lee/chipin/api/internal/repository/recurring"
	sessionrepo "github.com/pl3lee/chipin/api/internal/repository/session"
	userrepo "github.com/pl3lee/chipin/api/internal/repository/user"
	activityservice "github.com/pl3lee/chipin/api/internal/service/activity"
	authservice "github.com/pl3lee/chipin/api/internal/service/auth"
	balanceservice "github.com/pl3lee/chipin/api/internal/service/balance"
	expenseservice "github.com/pl3lee/chipin/api/internal/service/expense"
	groupservice "github.com/pl3lee/chipin/api/internal/service/group"
	insightsservice "github.com/pl3lee/chipin/api/internal/service/insights"
	oauthservice "github.com/pl3lee/chipin/api/internal/service/oauth"
	peopleservice "github.com/pl3lee/chipin/api/internal/service/people"
	recurringservice "github.com/pl3lee/chipin/api/internal/service/recurring"
	testpostgres "github.com/pl3lee/chipin/api/internal/testutil/postgres"
	"github.com/redis/go-redis/v9"
)

const (
	testAuthSecret = "mcp-integration-secret"
	wantToolCount  = 23
)

var wantTools = []string{
	"add_comment", "add_expense", "add_friend", "add_group_member", "convert_balances", "create_group", "create_itemized_expense_draft",
	"delete_expense", "explain_balance", "get_balances", "get_expense", "get_group",
	"get_group_balances", "list_activity", "list_categories", "list_expenses", "list_friends",
	"list_groups", "record_payment", "restore_expense", "settle_up_suggestions",
	"update_expense", "whoami",
}

type server struct {
	url   string
	http  *http.Client
	oauth *oauthrepo.RepositoryImpl
}

func newServer(t *testing.T) *server {
	t.Helper()

	pool := testpostgres.NewPool(t)
	queries := sqlc.New(pool)
	miniRedis := miniredis.RunT(t)
	redisClient := redis.NewClient(&redis.Options{Addr: miniRedis.Addr()})
	t.Cleanup(func() { _ = redisClient.Close() })

	cfg := config.Config{
		AppEnv:               "test",
		SessionTTL:           time.Hour,
		E2EAuthSecret:        testAuthSecret,
		OAuthAccessTokenTTL:  time.Hour,
		OAuthRefreshTokenTTL: 90 * 24 * time.Hour,
		UploadDir:            t.TempDir(),
		FXBaseURL:            "https://fx.invalid",
	}
	transactor := repositorydb.NewPgxTransactor(pool)
	userRepository := userrepo.NewUserRepository(queries)
	sessionRepository := sessionrepo.NewSessionRepository(redisClient)
	oauthRepository := oauthrepo.NewOAuthRepository(queries, transactor)
	signInRepository := identityrepo.NewSignInRepository(queries, transactor)
	authSvc := authservice.NewAuthService(
		userRepository,
		oauthRepository,
		sessionRepository,
		nil,
		signInRepository,
		nil,
		domainuser.SignupPolicy{Mode: cfg.SignupMode, AllowedEmails: cfg.SignupAllowedEmails},
		cfg.SessionTTL,
		domainanalytics.Noop{},
	)
	oauthSvc := oauthservice.NewOAuthService(
		oauthRepository,
		oauthRepository,
		oauthRepository,
		oauthRepository,
		oauthRepository,
		oauthRepository,
		clientdocumentgateway.NewGateway(cfg.AppEnv),
		cfg.PublicAppOrigin,
		cfg.OAuthAccessTokenTTL,
		cfg.OAuthRefreshTokenTTL,
	)
	activityRepository := activityrepo.NewActivityRepository(queries, transactor)
	peopleRepository := peoplerepo.NewPeopleRepository(queries, transactor)
	groupRepository := grouprepo.NewGroupRepository(queries, transactor, activityRepository)
	ledgerEntryRepository := ledgerentriesrepo.NewLedgerEntryRepository(queries)
	fxGateway := fxgateway.NewFXGateway(cfg.FXBaseURL, cfg.FXFallbackBaseURLs, redisClient, nil)
	balanceService := balanceservice.NewBalanceService(ledgerEntryRepository, fxGateway)
	insightsService := insightsservice.NewInsightsService(ledgerEntryRepository, fxGateway)
	peopleService := peopleservice.NewPeopleService(peopleRepository, groupRepository, activityRepository, balanceService)
	groupService := groupservice.NewGroupService(groupRepository, peopleRepository, balanceService, domainanalytics.Noop{})
	activityService := activityservice.NewActivityService(activityRepository)
	expenseRepository := expenserepo.NewExpenseRepository(queries, transactor, activityRepository)
	recurringRepository := recurringrepo.NewRecurringRepository(queries, transactor, expenseRepository)
	expenseService := expenseservice.NewExpenseService(expenseRepository, recurringRepository, receiptstore.NewReceiptStore(cfg.UploadDir), fxGateway, domainanalytics.Noop{})
	recurringService := recurringservice.NewRecurringService(recurringRepository)

	handler := api.New(cfg, api.Dependencies{
		AuthService:          authSvc,
		OAuthService:         oauthSvc,
		PeopleService:        peopleService,
		FriendsService:       peopleService,
		GroupService:         groupService,
		InviteService:        groupService,
		ActivityService:      activityService,
		ReminderService:      peopleService,
		BalanceService:       balanceService,
		FXService:            fxGateway,
		InsightsService:      insightsService,
		ExpenseService:       expenseService,
		ItemizedDraftService: expenseservice.NewItemizedDraftService(expenseRepository),
		PaymentService:       expenseService,
		RecurringService:     recurringService,
	})
	httpServer := httptest.NewServer(handler)
	t.Cleanup(httpServer.Close)

	return &server{url: httpServer.URL, http: &http.Client{Timeout: 30 * time.Second}, oauth: oauthRepository}
}

func (s *server) do(t *testing.T, method, path string, body io.Reader, headers map[string]string) *http.Response {
	t.Helper()

	req, err := http.NewRequest(method, s.url+path, body)
	require.NoError(t, err)
	for key, value := range headers {
		req.Header.Set(key, value)
	}
	resp, err := s.http.Do(req)
	require.NoError(t, err)
	t.Cleanup(func() { require.NoError(t, resp.Body.Close()) })

	return resp
}

func (s *server) session(t *testing.T) (string, string) {
	t.Helper()

	var body struct {
		UserID       string `json:"user_id"`
		SessionToken string `json:"session_token"`
	}
	resp := s.do(t, http.MethodPost, "/test/auth/session", strings.NewReader(`{"email":"alex@example.com","name":"Alex Rivera"}`), map[string]string{
		"Content-Type":       "application/json",
		"X-Test-Auth-Secret": testAuthSecret,
	})
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.NoError(t, json.NewDecoder(resp.Body).Decode(&body))
	require.NotEmpty(t, body.SessionToken)

	return body.SessionToken, body.UserID
}

// agentToken mints an OAuth grant and access token for the person directly in the
// store, the way an approval would, so the tool tests act as a connected agent.
func (s *server) agentToken(t *testing.T, userID string, scopes domainoauth.ScopeSet) string {
	t.Helper()

	parsed, err := uuid.Parse(userID)
	require.NoError(t, err)

	clientID, err := domainoauth.NewClientID()
	require.NoError(t, err)
	_, err = s.oauth.UpsertClient(context.Background(), domainoauth.Client{
		ID:           clientID,
		Kind:         domainoauth.ClientKindRegistered,
		Name:         "Integration agent",
		RedirectURIs: []string{"https://agent.example.test/callback"},
		GrantTypes:   domainoauth.DefaultGrantTypes,
		IssuedAt:     time.Now().UTC(),
	})
	require.NoError(t, err)

	grant, err := s.oauth.CreateGrant(context.Background(), domainoauth.Grant{
		ID:        newID(t),
		UserID:    parsed,
		ClientID:  clientID,
		Scopes:    scopes,
		CreatedAt: time.Now().UTC(),
	})
	require.NoError(t, err)

	secret, err := domainoauth.NewAccessToken()
	require.NoError(t, err)
	now := time.Now().UTC()
	_, err = s.oauth.CreateAccessToken(context.Background(), domainoauth.AccessToken{
		ID:        newID(t),
		GrantID:   grant.ID,
		TokenHash: secret.Hash,
		CreatedAt: now,
		ExpiresAt: now.Add(time.Hour),
	})
	require.NoError(t, err)

	return secret.Raw
}

func newID(t *testing.T) uuid.UUID {
	t.Helper()

	id, err := uuid.NewV7()
	require.NoError(t, err)

	return id
}

type bearerTransport struct {
	token string
	base  http.RoundTripper
}

func (t bearerTransport) RoundTrip(req *http.Request) (*http.Response, error) {
	cloned := req.Clone(req.Context())
	cloned.Header.Set("Authorization", "Bearer "+t.token)
	base := t.base
	if base == nil {
		base = http.DefaultTransport
	}

	return base.RoundTrip(cloned)
}

func (s *server) connect(t *testing.T, apiKey string) *sdk.ClientSession {
	t.Helper()

	client := sdk.NewClient(&sdk.Implementation{Name: "chipin-integration", Version: "0.0.1"}, nil)
	session, err := client.Connect(context.Background(), &sdk.StreamableClientTransport{
		Endpoint:             s.url + "/mcp",
		HTTPClient:           &http.Client{Transport: bearerTransport{token: apiKey}, Timeout: 30 * time.Second},
		DisableStandaloneSSE: true,
	}, nil)
	require.NoError(t, err)
	t.Cleanup(func() { require.NoError(t, session.Close()) })

	return session
}

func decodeStructured[T any](t *testing.T, result *sdk.CallToolResult) T {
	t.Helper()

	data, err := json.Marshal(result.StructuredContent)
	require.NoError(t, err)
	var out T
	require.NoError(t, json.Unmarshal(data, &out))

	return out
}

func sentenceOf(t *testing.T, result *sdk.CallToolResult) string {
	t.Helper()
	require.NotEmpty(t, result.Content)
	text, ok := result.Content[0].(*sdk.TextContent)
	require.True(t, ok)

	return text.Text
}

func callTool[Out any](t *testing.T, session *sdk.ClientSession, name string, args any) (Out, string) {
	t.Helper()

	result, err := session.CallTool(context.Background(), &sdk.CallToolParams{Name: name, Arguments: args})
	require.NoError(t, err)
	require.False(t, result.IsError, "tool %s failed: %s", name, sentenceOf(t, result))

	return decodeStructured[Out](t, result), sentenceOf(t, result)
}

func TestMCPListsToolsAndOperatesChipIn(t *testing.T) {
	t.Parallel()

	srv := newServer(t)
	sessionToken, userID := srv.session(t)
	session := srv.connect(t, srv.agentToken(t, userID, domainoauth.AllScopes()))
	_ = sessionToken

	tools, err := session.ListTools(context.Background(), nil)
	require.NoError(t, err)
	names := make([]string, 0, len(tools.Tools))
	for _, tool := range tools.Tools {
		names = append(names, tool.Name)
		require.NotEmpty(t, tool.Description)
		require.NotNil(t, tool.InputSchema)
	}
	slices.Sort(names)
	if len(names) != wantToolCount {
		t.Fatalf("tool count = %d, want %d: %v", len(names), wantToolCount, names)
	}
	require.Equal(t, wantTools, names)
	for _, tool := range tools.Tools {
		switch tool.Name {
		case "whoami", "list_groups", "get_group", "list_friends", "get_balances", "explain_balance",
			"get_group_balances", "list_expenses", "get_expense", "settle_up_suggestions",
			"list_activity", "list_categories":
			require.NotNil(t, tool.Annotations)
			require.True(t, tool.Annotations.ReadOnlyHint, "tool %s should be read only", tool.Name)
		case "delete_expense":
			require.NotNil(t, tool.Annotations)
			require.NotNil(t, tool.Annotations.DestructiveHint)
			require.True(t, *tool.Annotations.DestructiveHint, "delete_expense should be destructive")
		}
	}

	me, sentence := callTool[mcpserver.WhoAmIResult](t, session, "whoami", map[string]any{})
	require.Contains(t, sentence, "alex@example.com")
	require.Equal(t, "USD", me.DefaultCurrency)

	group, sentence := callTool[mcpserver.GetGroupResult](t, session, "create_group", map[string]any{
		"name":             "Lisbon trip",
		"kind":             "trip",
		"default_currency": "USD",
		"members": []map[string]any{
			{"name": "Sam Chen", "email": "sam@example.com"},
			{"name": "Grandma"},
		},
	})
	require.Contains(t, sentence, "Created Lisbon trip")
	require.Equal(t, "Lisbon trip", group.Group.Name)
	require.Len(t, group.Group.Members, 3)
	samID := memberID(t, group.Group, "Sam Chen")
	grandmaID := memberID(t, group.Group, "Grandma")

	written, sentence := callTool[mcpserver.ExpenseWriteResult](t, session, "add_expense", map[string]any{
		"description": "Dinner",
		"amount":      "84.20",
		"group":       "Lisbon trip",
	})
	require.Contains(t, sentence, `Added "Dinner" 84.20 USD in Lisbon trip`)
	require.NotNil(t, written.Expense)
	require.Equal(t, "84.20", written.Expense.Total)
	require.Equal(t, time.Now().UTC().Format(time.DateOnly), written.Expense.Date)
	require.Len(t, written.Shares, 3)
	shares := map[string]string{}
	for _, share := range written.Shares {
		shares[share.Person.ID] = share.Owed
	}
	require.Contains(t, shares, samID)
	require.Contains(t, shares, grandmaID)
	require.Equal(t, "84.20", sumDecimals(t, written.Shares))

	balances, _ := callTool[mcpserver.GetBalancesResult](t, session, "get_balances", map[string]any{})
	require.Len(t, balances.Balances.Totals, 1)
	require.Equal(t, "USD", balances.Balances.Totals[0].Currency)
	require.Equal(t, shares[samID], friendAmount(t, balances.Balances, samID))
	require.Equal(t, shares[grandmaID], friendAmount(t, balances.Balances, grandmaID))

	suggested, _ := callTool[mcpserver.SettleUpView](t, session, "settle_up_suggestions", map[string]any{"group": "Lisbon trip"})
	require.Len(t, suggested.Suggestions, 2)
	for _, suggestion := range suggested.Suggestions {
		require.Equal(t, "USD", suggestion.Currency)
		require.NotNil(t, suggestion.GroupID)
	}

	payment, sentence := callTool[mcpserver.PaymentResult](t, session, "record_payment", map[string]any{
		"group":  "Lisbon trip",
		"from":   "Sam Chen",
		"to":     "me",
		"amount": shares[samID],
	})
	require.Contains(t, sentence, "Recorded payment: Sam Chen paid you")
	require.Equal(t, "payment", payment.Expense.Kind)
	require.Equal(t, shares[samID], payment.Expense.Total)

	afterPayment, _ := callTool[mcpserver.GetBalancesResult](t, session, "get_balances", map[string]any{})
	require.Equal(t, "0.00", friendAmount(t, afterPayment.Balances, samID))
	require.Equal(t, shares[grandmaID], friendAmount(t, afterPayment.Balances, grandmaID))

	suggestions, _ := callTool[mcpserver.SettleUpView](t, session, "settle_up_suggestions", map[string]any{"group": "Lisbon trip"})
	require.Len(t, suggestions.Suggestions, 1)
	require.Equal(t, shares[grandmaID], suggestions.Suggestions[0].Amount)
	require.Equal(t, grandmaID, suggestions.Suggestions[0].From.ID)

	expenses, _ := callTool[mcpserver.ListExpensesResult](t, session, "list_expenses", map[string]any{"group": "Lisbon trip"})
	require.Len(t, expenses.Expenses, 2)
	deleted, sentence := callTool[mcpserver.ExpenseResult](t, session, "delete_expense", map[string]any{"expense_id": expenses.Expenses[1].ID})
	require.Contains(t, sentence, "Deleted")
	require.NotNil(t, deleted.Expense.DeletedAt)
	restored, _ := callTool[mcpserver.ExpenseResult](t, session, "restore_expense", map[string]any{"expense_id": expenses.Expenses[1].ID})
	require.Nil(t, restored.Expense.DeletedAt)

	activity, _ := callTool[mcpserver.ListActivityResult](t, session, "list_activity", map[string]any{"group": "Lisbon trip"})
	require.NotEmpty(t, activity.Activities)
	kinds := make([]string, 0, len(activity.Activities))
	for _, item := range activity.Activities {
		kinds = append(kinds, item.Kind)
		require.True(t, item.ViaAgent, "activity %s should record that an agent acted", item.Kind)
	}
	require.Contains(t, kinds, "payment_recorded")
	require.Contains(t, kinds, "expense_restored")
}

func TestMCPRequiresAnAccessToken(t *testing.T) {
	t.Parallel()

	srv := newServer(t)
	sessionToken, _ := srv.session(t)

	body := `{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18"}}`
	resp := srv.do(t, http.MethodPost, "/mcp", strings.NewReader(body), map[string]string{
		"Content-Type": "application/json",
		"Accept":       "application/json, text/event-stream",
	})
	require.Equal(t, http.StatusUnauthorized, resp.StatusCode)
	require.Contains(t, resp.Header.Get("WWW-Authenticate"), "resource_metadata=")

	resp = srv.do(t, http.MethodPost, "/mcp", strings.NewReader(body), map[string]string{
		"Content-Type":  "application/json",
		"Accept":        "application/json, text/event-stream",
		"Authorization": "Bearer " + sessionToken,
	})
	require.Equal(t, http.StatusUnauthorized, resp.StatusCode)

	resp = srv.do(t, http.MethodPost, "/mcp", strings.NewReader(body), map[string]string{
		"Content-Type":  "application/json",
		"Accept":        "application/json, text/event-stream",
		"Authorization": "Bearer " + domainoauth.AccessTokenPrefix + "not-a-real-token",
	})
	require.Equal(t, http.StatusUnauthorized, resp.StatusCode)
}

func TestMCPReceiptCreatesClaimableDraft(t *testing.T) {
	t.Parallel()
	srv := newServer(t)
	sessionToken, userID := srv.session(t)
	session := srv.connect(t, srv.agentToken(t, userID, domainoauth.AllScopes()))
	group, _ := callTool[mcpserver.GetGroupResult](t, session, "create_group", map[string]any{"name": "Trip dinner", "default_currency": "CAD"})
	args := map[string]any{
		"group": group.Group.ID, "description": "Dinner receipt", "currency": "CAD", "amount": "30.00",
		"items":  []map[string]any{{"name": "Pasta", "amount": "18.00"}, {"name": "Salad", "amount": "10.00", "shared": true}},
		"extras": "2.00",
	}
	readOnly := srv.connect(t, srv.agentToken(t, userID, domainoauth.NewScopeSet(domainoauth.ScopeRead)))
	denied, err := readOnly.CallTool(t.Context(), &sdk.CallToolParams{Name: "create_itemized_expense_draft", Arguments: args})
	require.NoError(t, err)
	require.True(t, denied.IsError)
	require.Contains(t, sentenceOf(t, denied), string(domainoauth.ScopeWrite))
	args["amount"] = "29.00"
	invalid, err := session.CallTool(t.Context(), &sdk.CallToolParams{Name: "create_itemized_expense_draft", Arguments: args})
	require.NoError(t, err)
	require.True(t, invalid.IsError)
	args["amount"] = "30.00"
	draft, _ := callTool[struct {
		ID  string `json:"draft_id"`
		URL string `json:"url"`
	}](t, session, "create_itemized_expense_draft", args)
	require.Contains(t, draft.URL, "?itemized-draft="+draft.ID)
	path := "/v1/groups/" + group.Group.ID + "/itemized-drafts/" + draft.ID
	response := srv.do(t, http.MethodGet, path, nil, map[string]string{"Authorization": "Bearer " + sessionToken})
	require.Equal(t, http.StatusOK, response.StatusCode)
	var body struct {
		ID        string `json:"id"`
		Allocated int    `json:"allocated_item_count"`
	}
	require.NoError(t, json.NewDecoder(response.Body).Decode(&body))
	require.Equal(t, draft.ID, body.ID)
	require.Equal(t, 1, body.Allocated)
}

func TestMCPEnforcesToolScopes(t *testing.T) {
	t.Parallel()

	srv := newServer(t)
	_, userID := srv.session(t)
	session := srv.connect(t, srv.agentToken(t, userID, domainoauth.NewScopeSet(domainoauth.ScopeRead)))

	me, _ := callTool[mcpserver.WhoAmIResult](t, session, "whoami", map[string]any{})
	require.NotEmpty(t, me.Person.ID)

	result, err := session.CallTool(context.Background(), &sdk.CallToolParams{
		Name:      "add_expense",
		Arguments: map[string]any{"description": "Dinner", "amount": "10.00"},
	})
	require.NoError(t, err)
	require.True(t, result.IsError, "a read-only token must not add an expense")
	require.Contains(t, sentenceOf(t, result), string(domainoauth.ScopeWrite))
}

func memberID(t *testing.T, group mcpserver.GroupView, name string) string {
	t.Helper()

	for _, member := range group.Members {
		if member.Name == name {
			return member.ID
		}
	}
	t.Fatalf("member %q not found in %v", name, group.Members)

	return ""
}

func friendAmount(t *testing.T, balances mcpserver.BalancesView, personID string) string {
	t.Helper()

	for _, friend := range balances.Friends {
		if friend.Person.ID != personID {
			continue
		}
		if len(friend.Balances) == 0 {
			return "0.00"
		}

		return friend.Balances[0].Amount
	}

	return "0.00"
}

func sumDecimals(t *testing.T, shares []mcpserver.ShareView) string {
	t.Helper()

	var total int64
	for _, share := range shares {
		minor, err := money.ParseDecimal(share.Owed, "USD")
		require.NoError(t, err)
		total += minor
	}

	return money.FormatDecimal(total, "USD")
}
