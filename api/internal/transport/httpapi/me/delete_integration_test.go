//go:build integration
// +build integration

package me_test

import (
	"encoding/json"
	"io"
	"net/http"
	"slices"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"
	"github.com/google/go-cmp/cmp/cmpopts"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	activityapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/activity"
	"github.com/pl3lee/chipin/api/internal/transport/httpapi/apitest"
	balancesapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/balances"
	expensesapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/expenses"
	expensetransport "github.com/pl3lee/chipin/api/internal/transport/httpapi/expensetransport"
	groupsapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/groups"
	meapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/me"
	peopleapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/people"
	persontransport "github.com/pl3lee/chipin/api/internal/transport/httpapi/persontransport"
	sharedapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/shared"
	"github.com/stretchr/testify/require"
)

type seededGroup struct {
	GroupID   string
	OtherID   string
	ExpenseID string
}

func TestDeleteMeRoutes_Integration_KeepsTheOtherMembersBalance(t *testing.T) {
	t.Parallel()

	server := apitest.NewServer(t)
	dev := server.NewAuthenticatedClient(t, "dev@example.com", "Dev User")
	other := server.NewAuthenticatedClient(t, "other@example.com", "Other User")
	group := seedSharedExpense(t, dev, other, "Shared flat", 5000)

	var before balancesapi.BalancesResponseBody
	resp := dev.RequestJSON(t, http.MethodGet, "/v1/balances", nil, &before)
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.Empty(t, cmp.Diff(balancesapi.BalancesResponseBody{
		Totals: []balancesapi.CurrencyTotalBody{{
			Currency:      "USD",
			OwedToMeMinor: 2500,
			NetMinor:      2500,
		}},
		Converted: &balancesapi.ConvertedTotalBody{
			Currency:      "USD",
			OwedToMeMinor: 2500,
			NetMinor:      2500,
			RatesDate:     today(),
		},
		Friends: []balancesapi.FriendBalanceBody{{
			Person:   personBody(other.UserID, "Other User", "other@example.com"),
			Balances: []balancesapi.MoneyBody{{AmountMinor: 2500, Currency: "USD"}},
			Groups: []balancesapi.GroupBalanceLineBody{{
				GroupID:   group.GroupID,
				GroupName: "Shared flat",
				Balances:  []balancesapi.MoneyBody{{AmountMinor: 2500, Currency: "USD"}},
			}},
		}},
		Groups: []balancesapi.GroupBalanceBody{{
			GroupID:  group.GroupID,
			Balances: []balancesapi.MoneyBody{{AmountMinor: 2500, Currency: "USD"}},
		}},
	}, before))

	resp = other.RequestJSON(t, http.MethodDelete, "/v1/me", map[string]string{"confirm": "DELETE"}, nil)
	require.Equal(t, http.StatusNoContent, resp.StatusCode)

	var after balancesapi.BalancesResponseBody
	resp = dev.RequestJSON(t, http.MethodGet, "/v1/balances", nil, &after)
	require.Equal(t, http.StatusOK, resp.StatusCode)

	require.Empty(t, cmp.Diff(balancesapi.BalancesResponseBody{
		Totals: []balancesapi.CurrencyTotalBody{{
			Currency:      "USD",
			OwedToMeMinor: 2500,
			NetMinor:      2500,
		}},
		Converted: &balancesapi.ConvertedTotalBody{
			Currency:      "USD",
			OwedToMeMinor: 2500,
			NetMinor:      2500,
			RatesDate:     today(),
		},
		Friends: []balancesapi.FriendBalanceBody{{
			Person:   deletedPersonBody(other.UserID),
			Balances: []balancesapi.MoneyBody{{AmountMinor: 2500, Currency: "USD"}},
			Groups: []balancesapi.GroupBalanceLineBody{{
				GroupID:   group.GroupID,
				GroupName: "Shared flat",
				Balances:  []balancesapi.MoneyBody{{AmountMinor: 2500, Currency: "USD"}},
			}},
		}},
		Groups: []balancesapi.GroupBalanceBody{{
			GroupID:  group.GroupID,
			Balances: []balancesapi.MoneyBody{{AmountMinor: 2500, Currency: "USD"}},
		}},
	}, after))
}

func TestDeleteMeRoutes_Integration_StopsSessionsAndAgentTokens(t *testing.T) {
	t.Parallel()

	server := apitest.NewServer(t)
	client := server.NewAuthenticatedClient(t, "leave@example.com", "Leaving User")
	agentToken := client.NewAgentToken(t)

	resp := client.RequestJSON(t, http.MethodDelete, "/v1/me", map[string]string{"confirm": "DELETE"}, nil)
	require.Equal(t, http.StatusNoContent, resp.StatusCode)

	var errorBody sharedapi.ErrorModel
	resp = client.RequestJSON(t, http.MethodGet, "/v1/me", nil, &errorBody)
	require.Equal(t, http.StatusUnauthorized, resp.StatusCode)
	require.Empty(t, cmp.Diff(sharedapi.ErrorModel{
		Status: http.StatusUnauthorized,
		Title:  "Unauthorized",
		Detail: "invalid credentials",
		Key:    sharedapi.ErrorKeyInvalidCredentials,
	}, errorBody))

	var agentError sharedapi.ErrorModel
	resp = server.RequestJSON(t, nil, http.MethodGet, "/v1/me", nil, &agentError, apitest.WithHeader("Authorization", "Bearer "+agentToken))
	require.Equal(t, http.StatusUnauthorized, resp.StatusCode)
	require.Empty(t, cmp.Diff(sharedapi.ErrorModel{
		Status: http.StatusUnauthorized,
		Title:  "Unauthorized",
		Detail: "invalid or expired access token",
		Key:    sharedapi.ErrorKeyInvalidCredentials,
	}, agentError))
}

func TestDeleteMeRoutes_Integration_DeletesThePushDevices(t *testing.T) {
	t.Parallel()

	server := apitest.NewServer(t)
	client := server.NewAuthenticatedClient(t, "push-devices@example.com", "Pushing User")

	resp := client.RequestJSON(t, http.MethodPut, "/v1/me/push-devices", map[string]string{
		"token":    "ExpoPushToken[integration]",
		"platform": "ios",
	}, nil)
	require.Equal(t, http.StatusNoContent, resp.StatusCode)

	var devices int
	require.NoError(t, server.Pool().QueryRow(t.Context(), "SELECT count(*) FROM push_devices WHERE user_id = $1::uuid", client.UserID).Scan(&devices))
	require.Equal(t, 1, devices)

	resp = client.RequestJSON(t, http.MethodDelete, "/v1/me", map[string]string{"confirm": "DELETE"}, nil)
	require.Equal(t, http.StatusNoContent, resp.StatusCode)

	require.NoError(t, server.Pool().QueryRow(t.Context(), "SELECT count(*) FROM push_devices WHERE user_id = $1::uuid", client.UserID).Scan(&devices))
	require.Zero(t, devices)
}

func TestDeleteMeRoutes_Integration_DeletesAPrivateGroup(t *testing.T) {
	t.Parallel()

	server := apitest.NewServer(t)
	client := server.NewAuthenticatedClient(t, "private@example.com", "Private User")

	group := createGroup(t, client, "Only me", []map[string]string{{"name": "Grandma"}})

	resp := client.RequestJSON(t, http.MethodDelete, "/v1/me", map[string]string{"confirm": "DELETE"}, nil)
	require.Equal(t, http.StatusNoContent, resp.StatusCode)

	var groups int
	require.NoError(t, server.Pool().QueryRow(t.Context(), "SELECT count(*) FROM groups WHERE id = $1::uuid", group.GroupID).Scan(&groups))
	require.Zero(t, groups)
}

func TestDeleteMeRoutes_Integration_KeepsThePersonInASharedGroup(t *testing.T) {
	t.Parallel()

	server := apitest.NewServer(t)
	dev := server.NewAuthenticatedClient(t, "stay@example.com", "Staying User")
	other := server.NewAuthenticatedClient(t, "gone@example.com", "Leaving User")
	group := seedSharedExpense(t, dev, other, "Shared flat", 5000)

	var beforeGroup groupsapi.GroupBody
	resp := dev.RequestJSON(t, http.MethodGet, "/v1/groups/"+group.GroupID, nil, &beforeGroup)
	require.Equal(t, http.StatusOK, resp.StatusCode)
	beforeExpenses := listExpenses(t, dev, "?group_id="+group.GroupID)

	resp = other.RequestJSON(t, http.MethodDelete, "/v1/me", map[string]string{"confirm": "DELETE"}, nil)
	require.Equal(t, http.StatusNoContent, resp.StatusCode)

	var afterGroup groupsapi.GroupBody
	resp = dev.RequestJSON(t, http.MethodGet, "/v1/groups/"+group.GroupID, nil, &afterGroup)
	require.Equal(t, http.StatusOK, resp.StatusCode)
	afterExpenses := listExpenses(t, dev, "?group_id="+group.GroupID)

	// Deletion rewrites the person on the records and changes nothing else.
	require.Empty(t, cmp.Diff(deletedMemberGroup(beforeGroup, group.OtherID), afterGroup))
	require.Empty(t, cmp.Diff(deletedPeopleExpenses(beforeExpenses, group.OtherID), afterExpenses))
}

func TestDeleteMeRoutes_Integration_TheOtherSideCanStillSettle(t *testing.T) {
	t.Parallel()

	server := apitest.NewServer(t)
	dev := server.NewAuthenticatedClient(t, "settle@example.com", "Settling User")
	other := server.NewAuthenticatedClient(t, "settled@example.com", "Leaving User")
	group := seedSharedExpense(t, dev, other, "Shared flat", 5000)

	resp := other.RequestJSON(t, http.MethodDelete, "/v1/me", map[string]string{"confirm": "DELETE"}, nil)
	require.Equal(t, http.StatusNoContent, resp.StatusCode)

	var payment expensetransport.Expense
	resp = dev.RequestJSON(t, http.MethodPost, "/v1/payments", map[string]any{
		"group_id":       group.GroupID,
		"from_person_id": other.UserID,
		"to_person_id":   dev.UserID,
		"currency":       "USD",
		"amount_minor":   2500,
		"date":           "2026-11-21",
	}, &payment)
	require.Equal(t, http.StatusCreated, resp.StatusCode)
	require.Empty(t, cmp.Diff(expensetransport.Expense{
		GroupID:     &group.GroupID,
		GroupName:   "Shared flat",
		Description: "Payment",
		Category:    "payment",
		Currency:    "USD",
		TotalMinor:  2500,
		Date:        "2026-11-21",
		SplitMethod: "exact",
		Payers: []expensetransport.Payer{
			{Person: deletedPersonBody(other.UserID), PaidMinor: 2500},
		},
		Shares: []expensetransport.Share{{
			Person:    personBody(dev.UserID, "Settling User", "settle@example.com"),
			OwedMinor: 2500,
			Value:     "2500",
		}},
		Items:         []expensetransport.Item{},
		Repeat:        "none",
		CommentCount:  0,
		MyEffectMinor: -2500,
		CreatedBy:     personBody(dev.UserID, "Settling User", "settle@example.com"),
		UpdatedBy:     personBody(dev.UserID, "Settling User", "settle@example.com"),
		Kind:          "payment",
	}, payment, cmpopts.IgnoreFields(expensetransport.Expense{}, "ID", "CreatedAt", "UpdatedAt")))

	var after balancesapi.BalancesResponseBody
	resp = dev.RequestJSON(t, http.MethodGet, "/v1/balances", nil, &after)
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.Empty(t, cmp.Diff(balancesapi.BalancesResponseBody{
		Totals:    []balancesapi.CurrencyTotalBody{},
		Converted: &balancesapi.ConvertedTotalBody{Currency: "USD", RatesDate: today()},
		Friends: []balancesapi.FriendBalanceBody{{
			Person:   deletedPersonBody(other.UserID),
			Balances: []balancesapi.MoneyBody{},
		}},
		Groups: []balancesapi.GroupBalanceBody{{
			GroupID:  group.GroupID,
			Balances: []balancesapi.MoneyBody{},
		}},
	}, after))
}

func TestDeleteMeRoutes_Integration_ANewRecordCannotNameTheDeletedPerson(t *testing.T) {
	t.Parallel()

	server := apitest.NewServer(t)
	dev := server.NewAuthenticatedClient(t, "picker@example.com", "Picking User")
	other := server.NewAuthenticatedClient(t, "hidden@example.com", "Leaving User")
	seedSharedExpense(t, dev, other, "Shared flat", 5000)

	resp := other.RequestJSON(t, http.MethodDelete, "/v1/me", map[string]string{"confirm": "DELETE"}, nil)
	require.Equal(t, http.StatusNoContent, resp.StatusCode)

	var people peopleapi.ListPeopleResponseBody
	resp = dev.RequestJSON(t, http.MethodGet, "/v1/people", nil, &people)
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.Empty(t, cmp.Diff(peopleapi.ListPeopleResponseBody{People: []persontransport.Person{}}, people))

	var groupError sharedapi.ErrorModel
	resp = dev.RequestJSON(t, http.MethodPost, "/v1/groups", map[string]any{
		"name":             "New trip",
		"kind":             "trip",
		"default_currency": "USD",
		"members":          []map[string]string{{"person_id": other.UserID}},
	}, &groupError)
	require.Equal(t, http.StatusUnprocessableEntity, resp.StatusCode)
	require.Empty(t, cmp.Diff(sharedapi.ErrorModel{
		Status: http.StatusUnprocessableEntity,
		Title:  "Unprocessable Entity",
		Detail: "a deleted person cannot be added to a group",
		Key:    sharedapi.ErrorKeyInvalidRequest,
	}, groupError))

	var reminderError sharedapi.ErrorModel
	resp = dev.RequestJSON(t, http.MethodPost, "/v1/reminders", map[string]string{"person_id": other.UserID}, &reminderError)
	require.Equal(t, http.StatusUnprocessableEntity, resp.StatusCode)
	require.Empty(t, cmp.Diff(sharedapi.ErrorModel{
		Status: http.StatusUnprocessableEntity,
		Title:  "Unprocessable Entity",
		Detail: "you cannot remind a deleted person",
		Key:    sharedapi.ErrorKeyInvalidRequest,
	}, reminderError))
}

func TestDeleteMeRoutes_Integration_TheSurvivorsCanStillEditASharedExpense(t *testing.T) {
	t.Parallel()

	server := apitest.NewServer(t)
	dev := server.NewAuthenticatedClient(t, "editor@example.com", "Editing User")
	other := server.NewAuthenticatedClient(t, "edited@example.com", "Leaving User")
	group := seedSharedExpense(t, dev, other, "Shared flat", 5000)

	resp := other.RequestJSON(t, http.MethodDelete, "/v1/me", map[string]string{"confirm": "DELETE"}, nil)
	require.Equal(t, http.StatusNoContent, resp.StatusCode)

	var updated expensetransport.Expense
	resp = dev.RequestJSON(t, http.MethodPut, "/v1/expenses/"+group.ExpenseID, map[string]any{
		"group_id":    group.GroupID,
		"description": "Groceries and coffee",
		"category":    "groceries",
		"currency":    "USD",
		"total_minor": 5000,
		"date":        "2026-11-20",
		"payers": []map[string]any{
			{"person_id": dev.UserID, "paid_minor": 5000},
		},
		"split": map[string]any{
			"method": "equal",
			"participants": []map[string]any{
				{"person_id": dev.UserID},
				{"person_id": other.UserID},
			},
		},
	}, &updated)
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.Empty(t, cmp.Diff(expensetransport.Expense{
		ID:          group.ExpenseID,
		Kind:        "expense",
		GroupID:     &group.GroupID,
		GroupName:   "Shared flat",
		Description: "Groceries and coffee",
		Category:    "groceries",
		Currency:    "USD",
		TotalMinor:  5000,
		Date:        "2026-11-20",
		SplitMethod: "equal",
		Payers: []expensetransport.Payer{{
			Person:    personBody(dev.UserID, "Editing User", "editor@example.com"),
			PaidMinor: 5000,
		}},
		Shares: []expensetransport.Share{
			{Person: personBody(dev.UserID, "Editing User", "editor@example.com"), OwedMinor: 2500},
			{Person: deletedPersonBody(other.UserID), OwedMinor: 2500},
		},
		Items:         []expensetransport.Item{},
		Repeat:        "none",
		MyEffectMinor: 2500,
		CreatedBy:     personBody(dev.UserID, "Editing User", "editor@example.com"),
		UpdatedBy:     personBody(dev.UserID, "Editing User", "editor@example.com"),
	}, updated, cmpopts.IgnoreFields(expensetransport.Expense{}, "CreatedAt", "UpdatedAt")))
}

func TestDeleteMeRoutes_Integration_ANewExpenseCannotNameTheDeletedPerson(t *testing.T) {
	t.Parallel()

	server := apitest.NewServer(t)
	dev := server.NewAuthenticatedClient(t, "new-expense@example.com", "Adding User")
	other := server.NewAuthenticatedClient(t, "gone-expense@example.com", "Leaving User")
	group := seedSharedExpense(t, dev, other, "Shared flat", 5000)

	resp := other.RequestJSON(t, http.MethodDelete, "/v1/me", map[string]string{"confirm": "DELETE"}, nil)
	require.Equal(t, http.StatusNoContent, resp.StatusCode)

	var body sharedapi.ErrorModel
	resp = dev.RequestJSON(t, http.MethodPost, "/v1/expenses", map[string]any{
		"group_id":    group.GroupID,
		"description": "Taxi",
		"category":    "taxi",
		"currency":    "USD",
		"total_minor": 1200,
		"date":        "2026-11-22",
		"payers": []map[string]any{
			{"person_id": dev.UserID, "paid_minor": 1200},
		},
		"split": map[string]any{
			"method": "equal",
			"participants": []map[string]any{
				{"person_id": dev.UserID},
				{"person_id": other.UserID},
			},
		},
	}, &body)
	require.Equal(t, http.StatusUnprocessableEntity, resp.StatusCode)
	require.Empty(t, cmp.Diff(sharedapi.ErrorModel{
		Status: http.StatusUnprocessableEntity,
		Title:  "Unprocessable Entity",
		Detail: "a deleted person cannot take part in a new expense",
		Key:    sharedapi.ErrorKeyInvalidRequest,
	}, body))
}

func TestDeleteMeRoutes_Integration_SameGoogleAccountSignsUpAgain(t *testing.T) {
	t.Parallel()

	server := apitest.NewServer(t)
	client := server.NewAuthenticatedClient(t, "again@example.com", "First Life")

	resp := client.RequestJSON(t, http.MethodDelete, "/v1/me", map[string]string{"confirm": "DELETE"}, nil)
	require.Equal(t, http.StatusNoContent, resp.StatusCode)

	second := server.NewAuthenticatedClient(t, "again@example.com", "Second Life")

	require.NotEqual(t, client.UserID, second.UserID)

	var me meapi.MeResponseBody
	resp = second.RequestJSON(t, http.MethodGet, "/v1/me", nil, &me)
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.Empty(t, cmp.Diff(meapi.MeResponseBody{
		ID:              second.UserID,
		Name:            "Second Life",
		Email:           stringPointer("again@example.com"),
		AvatarURL:       "",
		IsPlaceholder:   false,
		DefaultCurrency: domainuser.DefaultCurrency,
	}, me))
}

func TestDeleteMeRoutes_Integration_RejectsAWrongConfirmation(t *testing.T) {
	t.Parallel()

	server := apitest.NewServer(t)
	client := server.NewAuthenticatedClient(t, "wrong-confirm@example.com", "Careful User")

	var before meapi.MeResponseBody
	resp := client.RequestJSON(t, http.MethodGet, "/v1/me", nil, &before)
	require.Equal(t, http.StatusOK, resp.StatusCode)

	var body sharedapi.ErrorModel
	resp = client.RequestJSON(t, http.MethodDelete, "/v1/me", map[string]string{"confirm": "delete"}, &body)
	require.Equal(t, http.StatusUnprocessableEntity, resp.StatusCode)
	require.Empty(t, cmp.Diff(sharedapi.ErrorModel{
		Status: http.StatusUnprocessableEntity,
		Title:  "Unprocessable Entity",
		Detail: `confirm must be "DELETE"`,
		Key:    sharedapi.ErrorKeyInvalidConfirm,
	}, body))

	var after meapi.MeResponseBody
	resp = client.RequestJSON(t, http.MethodGet, "/v1/me", nil, &after)
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.Empty(t, cmp.Diff(before, after))
}

func TestDeleteMeRoutes_Integration_RefusesAnAgentToken(t *testing.T) {
	t.Parallel()

	server := apitest.NewServer(t)
	client := server.NewAuthenticatedClient(t, "agent@example.com", "Scripted User")
	agentToken := client.NewAgentToken(t)

	var before meapi.MeResponseBody
	resp := client.RequestJSON(t, http.MethodGet, "/v1/me", nil, &before)
	require.Equal(t, http.StatusOK, resp.StatusCode)

	var body sharedapi.ErrorModel
	resp = server.RequestJSON(t, nil, http.MethodDelete, "/v1/me", map[string]string{"confirm": "DELETE"}, &body, apitest.WithHeader("Authorization", "Bearer "+agentToken))
	require.Equal(t, http.StatusForbidden, resp.StatusCode)
	require.Empty(t, cmp.Diff(sharedapi.ErrorModel{
		Status: http.StatusForbidden,
		Title:  "Forbidden",
		Detail: "deleting an account needs a browser session",
		Key:    sharedapi.ErrorKeySessionRequired,
	}, body))

	var after meapi.MeResponseBody
	resp = client.RequestJSON(t, http.MethodGet, "/v1/me", nil, &after)
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.Empty(t, cmp.Diff(before, after))
}

// A person who settled up and left still has records in the group. Deleting the
// other member must not take them: the group stays, with its expenses and the
// payment, even though no living person is a current member.
func TestDeleteMeRoutes_Integration_KeepsAGroupAFormerMemberShared(t *testing.T) {
	t.Parallel()

	server := apitest.NewServer(t)
	host := server.NewAuthenticatedClient(t, "host@example.com", "Host User")
	former := server.NewAuthenticatedClient(t, "former@example.com", "Former Member")
	group := seedSharedExpense(t, host, former, "Going away", 2000)

	var payment expensetransport.Expense
	resp := former.RequestJSON(t, http.MethodPost, "/v1/payments", map[string]any{
		"group_id":       group.GroupID,
		"from_person_id": former.UserID,
		"to_person_id":   host.UserID,
		"currency":       "USD",
		"amount_minor":   1000,
		"date":           "2026-11-21",
	}, &payment)
	require.Equal(t, http.StatusCreated, resp.StatusCode)

	resp = former.RequestJSON(t, http.MethodDelete, "/v1/groups/"+group.GroupID+"/members/"+former.UserID, nil, nil)
	require.Equal(t, http.StatusOK, resp.StatusCode)

	resp = host.RequestJSON(t, http.MethodDelete, "/v1/me", map[string]string{"confirm": "DELETE"}, nil)
	require.Equal(t, http.StatusNoContent, resp.StatusCode)

	var groups int
	require.NoError(t, server.Pool().QueryRow(t.Context(), "SELECT count(*) FROM groups WHERE id = $1::uuid", group.GroupID).Scan(&groups))
	require.Equal(t, 1, groups)

	var expenses int
	require.NoError(t, server.Pool().QueryRow(t.Context(), "SELECT count(*) FROM expenses WHERE group_id = $1::uuid", group.GroupID).Scan(&expenses))
	require.Equal(t, 2, expenses)

	var formerPaid int
	require.NoError(t, server.Pool().QueryRow(t.Context(),
		"SELECT count(*) FROM expense_payers WHERE expense_id = $1::uuid AND user_id = $2::uuid",
		payment.ID, former.UserID,
	).Scan(&formerPaid))
	require.Equal(t, 1, formerPaid)

	var rows int
	require.NoError(t, server.Pool().QueryRow(t.Context(),
		"SELECT count(*) FROM group_members WHERE group_id = $1::uuid AND user_id = $2::uuid AND removed_at IS NOT NULL",
		group.GroupID, former.UserID,
	).Scan(&rows))
	require.Equal(t, 1, rows)
}

// The feed renders the subject from users, so no surface reads the name an old
// row may still carry in its payload: after the deletion they all say "Deleted
// user", never the name.
func TestDeleteMeRoutes_Integration_ServesNoNameFromAPayload(t *testing.T) {
	t.Parallel()

	const oldName = "Beatrice Nightingale"

	server := apitest.NewServer(t)
	keeper := server.NewAuthenticatedClient(t, "keeper@example.com", "Keeper User")
	leaving := server.NewAuthenticatedClient(t, "beatrice@example.com", oldName)
	group := seedSharedExpense(t, keeper, leaving, "Shared flat", 2000)

	resp := keeper.RequestJSON(t, http.MethodPost, "/v1/reminders", map[string]any{
		"person_id": leaving.UserID,
		"group_id":  group.GroupID,
	}, nil)
	require.Equal(t, http.StatusNoContent, resp.StatusCode)

	// A row written before the name stopped being copied into the payload.
	_, err := server.Pool().Exec(t.Context(), `
		UPDATE activities
		SET payload = payload || jsonb_build_object('subject_person_name', $1::text)
		WHERE kind = 'reminder_sent' AND payload ->> 'subject_person_id' = $2::text
	`, oldName, leaving.UserID)
	require.NoError(t, err)

	var storedBefore int
	require.NoError(t, server.Pool().QueryRow(t.Context(),
		"SELECT count(*) FROM activities WHERE payload ->> 'subject_person_name' = $1", oldName,
	).Scan(&storedBefore))
	require.Equal(t, 1, storedBefore)

	var before activityapi.ListActivitiesResponseBody
	resp = keeper.RequestJSON(t, http.MethodGet, "/v1/activity", nil, &before)
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.Contains(t, marshalJSON(t, before), oldName)

	resp = leaving.RequestJSON(t, http.MethodDelete, "/v1/me", map[string]string{"confirm": "DELETE"}, nil)
	require.Equal(t, http.StatusNoContent, resp.StatusCode)

	var feed activityapi.ListActivitiesResponseBody
	resp = keeper.RequestJSON(t, http.MethodGet, "/v1/activity", nil, &feed)
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.NotContains(t, marshalJSON(t, feed), oldName)

	var history activityapi.ExpenseHistoryResponseBody
	resp = keeper.RequestJSON(t, http.MethodGet, "/v1/expenses/"+group.ExpenseID+"/history", nil, &history)
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.NotContains(t, marshalJSON(t, history), oldName)

	var shared groupsapi.GroupBody
	resp = keeper.RequestJSON(t, http.MethodGet, "/v1/groups/"+group.GroupID, nil, &shared)
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.NotContains(t, marshalJSON(t, shared), oldName)
	require.Empty(t, cmp.Diff(deletedMemberGroup(shared, leaving.UserID), shared))

	var people peopleapi.ListPeopleResponseBody
	resp = keeper.RequestJSON(t, http.MethodGet, "/v1/people", nil, &people)
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.NotContains(t, marshalJSON(t, people), oldName)

	csv := requestCSV(t, keeper, "/v1/export/expenses.csv")
	require.NotContains(t, csv, oldName)
}

func seedSharedExpense(t *testing.T, dev *apitest.Client, other *apitest.Client, name string, totalMinor int64) seededGroup {
	t.Helper()

	group := createGroup(t, dev, name, []map[string]string{{"person_id": other.UserID}})

	var expense expensetransport.Expense
	resp := dev.RequestJSON(t, http.MethodPost, "/v1/expenses", map[string]any{
		"group_id":    group.GroupID,
		"description": "Groceries",
		"category":    "groceries",
		"currency":    "USD",
		"total_minor": totalMinor,
		"date":        "2026-11-20",
		"payers": []map[string]any{
			{"person_id": dev.UserID, "paid_minor": totalMinor},
		},
		"split": map[string]any{
			"method": "equal",
			"participants": []map[string]any{
				{"person_id": dev.UserID},
				{"person_id": other.UserID},
			},
		},
	}, &expense)
	require.Equal(t, http.StatusCreated, resp.StatusCode)

	group.OtherID = other.UserID
	group.ExpenseID = expense.ID

	return group
}

func createGroup(t *testing.T, client *apitest.Client, name string, members []map[string]string) seededGroup {
	t.Helper()

	var body groupsapi.GroupBody
	resp := client.RequestJSON(t, http.MethodPost, "/v1/groups", map[string]any{
		"name":             name,
		"kind":             "home",
		"default_currency": "USD",
		"members":          members,
	}, &body)
	require.Equal(t, http.StatusOK, resp.StatusCode)

	return seededGroup{GroupID: body.ID}
}

func listExpenses(t *testing.T, client *apitest.Client, query string) []expensetransport.Expense {
	t.Helper()

	var body expensesapi.ListExpensesResponseBody
	resp := client.RequestJSON(t, http.MethodGet, "/v1/expenses"+query, nil, &body)
	require.Equal(t, http.StatusOK, resp.StatusCode)

	return body.Expenses
}

// deletedMemberGroup is the group as the surviving member sees it after their
// friend deleted the account: every other field is untouched.
func deletedMemberGroup(group groupsapi.GroupBody, personID string) groupsapi.GroupBody {
	members := slices.Clone(group.Members)
	for index, member := range members {
		if member.ID == personID {
			members[index].Person = deletedPersonBody(personID)
		}
	}
	group.Members = members

	return group
}

func deletedPeopleExpenses(expenses []expensetransport.Expense, personID string) []expensetransport.Expense {
	out := make([]expensetransport.Expense, len(expenses))
	copy(out, expenses)
	for index := range out {
		payers := slices.Clone(out[index].Payers)
		for payerIndex, payer := range payers {
			if payer.Person.ID == personID {
				payers[payerIndex].Person = deletedPersonBody(personID)
			}
		}
		out[index].Payers = payers

		shares := slices.Clone(out[index].Shares)
		for shareIndex, share := range shares {
			if share.Person.ID == personID {
				shares[shareIndex].Person = deletedPersonBody(personID)
			}
		}
		out[index].Shares = shares
	}

	return out
}

// deletedPersonBody is how every surface renders a person who deleted their
// account: the name is rewritten, the identity fields are empty, and the person
// is neither a member nor a claimable placeholder.
func deletedPersonBody(personID string) persontransport.Person {
	return persontransport.Person{
		ID:            personID,
		Name:          domainuser.DeletedPersonName,
		Email:         nil,
		AvatarURL:     "",
		IsPlaceholder: false,
		IsDeleted:     true,
	}
}

func personBody(personID string, name string, email string) persontransport.Person {
	return persontransport.Person{
		ID:            personID,
		Name:          name,
		Email:         &email,
		AvatarURL:     "",
		IsPlaceholder: false,
	}
}

func marshalJSON(t *testing.T, value any) string {
	t.Helper()

	encoded, err := json.Marshal(value)
	require.NoError(t, err)

	return string(encoded)
}

func requestCSV(t *testing.T, client *apitest.Client, path string) string {
	t.Helper()

	req, err := http.NewRequest(http.MethodGet, client.ServerURL()+path, nil)
	require.NoError(t, err)
	req.Header.Set("Authorization", "Bearer "+client.SessionToken)

	resp, err := http.DefaultClient.Do(req)
	require.NoError(t, err)
	defer func() { require.NoError(t, resp.Body.Close()) }()
	require.Equal(t, http.StatusOK, resp.StatusCode)

	body, err := io.ReadAll(resp.Body)
	require.NoError(t, err)

	return string(body)
}

func today() string {
	return time.Now().UTC().Format(time.DateOnly)
}

func stringPointer(value string) *string {
	return &value
}
