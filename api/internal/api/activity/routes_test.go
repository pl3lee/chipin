package activity_test

import (
	"net/http"
	"testing"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"github.com/google/go-cmp/cmp"
	"github.com/google/uuid"
	activityapi "github.com/pl3lee/chipin/api/internal/api/activity"
	"github.com/pl3lee/chipin/api/internal/api/apitest"
	persontransport "github.com/pl3lee/chipin/api/internal/api/persontransport"
	sharedapi "github.com/pl3lee/chipin/api/internal/api/shared"
	domainactivity "github.com/pl3lee/chipin/api/internal/domain/activity"
	domainexpense "github.com/pl3lee/chipin/api/internal/domain/expense"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	activityservice "github.com/pl3lee/chipin/api/internal/service/activity"
	authservice "github.com/pl3lee/chipin/api/internal/service/auth"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"
)

var (
	meID       = uuid.MustParse("0195df03-b401-7000-8000-000000030001")
	actorID    = uuid.MustParse("0195df03-b401-7000-8000-000000030002")
	subjectID  = uuid.MustParse("0195df03-b401-7000-8000-000000030003")
	groupID    = uuid.MustParse("0195df03-b401-7000-8000-000000030004")
	expenseID  = uuid.MustParse("0195df03-b401-7000-8000-000000030005")
	activityID = uuid.MustParse("0195df03-b401-7000-8000-000000030006")
	createdAt  = time.Date(2026, 3, 30, 10, 0, 0, 0, time.UTC)
)

func newHandler(t *testing.T, service activityapi.Service, authService sharedapi.AuthService) http.Handler {
	t.Helper()

	return apitest.NewHumaHandler(func(api huma.API) {
		activityapi.RegisterRoutes(api, service, authService)
	})
}

func newAuth(t *testing.T) *sharedapi.AuthServiceMock {
	t.Helper()

	authSvc := sharedapi.NewAuthServiceMock(t)
	authSvc.EXPECT().Authenticate(mock.Anything, authservice.AuthenticateInput{SessionToken: "unit-token"}).Return(authservice.AuthenticateOutput{
		User: domainuser.User{ID: meID, Name: "Alex Rivera", HasIdentity: true},
	}, nil).Maybe()

	return authSvc
}

func sampleItem() domainactivity.FeedItem {
	totalMinor := int64(8420)
	payloadSubjectID := subjectID

	return domainactivity.FeedItem{
		ID:            activityID,
		Kind:          domainactivity.KindExpenseUpdated,
		Actor:         domainuser.User{ID: actorID, Name: "Sam Chen", Email: "sam@example.com", HasIdentity: true},
		ViaAgent:      true,
		GroupID:       groupID,
		GroupName:     "Flat",
		ExpenseID:     expenseID,
		Payload:       domainactivity.Payload{ExpenseDescription: "Groceries", TotalMinor: &totalMinor, Currency: "USD", ChangedFields: []string{"total_minor"}, SubjectPersonID: &payloadSubjectID},
		SubjectPerson: &domainuser.User{ID: subjectID, Name: "Grandma"},
		MyEffectMinor: 4210,
		SubjectExpense: &domainactivity.SubjectExpense{
			Currency: "USD", TotalMinor: 8420, Kind: domainexpense.KindExpense,
		},
		CreatedAt: createdAt,
		Read:      true,
	}
}

func sampleActivityBody() activityapi.ActivityBody {
	group := groupID.String()
	expense := expenseID.String()
	totalMinor := int64(8420)

	return activityapi.ActivityBody{
		ID:       activityID.String(),
		Kind:     "expense_updated",
		Actor:    &persontransport.Person{ID: actorID.String(), Name: "Sam Chen", Email: emailPtr("sam@example.com")},
		ViaAgent: true, GroupID: &group, GroupName: "Flat", ExpenseID: &expense,
		Payload: activityapi.ActivityPayloadBody{
			ExpenseDescription: "Groceries", TotalMinor: &totalMinor, Currency: "USD", ChangedFields: []string{"total_minor"},
			SubjectPerson: &persontransport.Person{ID: subjectID.String(), Name: "Grandma", IsPlaceholder: true},
		},
		MyEffectMinor: 4210,
		SubjectExpense: &activityapi.SubjectExpenseBody{
			Currency: "USD", TotalMinor: 8420, Kind: "expense",
		},
		CreatedAt: "2026-03-30T10:00:00Z",
		Read:      true,
	}
}

func TestActivityRoutes_List(t *testing.T) {
	t.Parallel()

	nextCursor := uuid.MustParse("0195df03-b401-7000-8000-000000030007")
	nextCreatedAt := createdAt.Add(-time.Minute)
	service := activityapi.NewServiceMock(t)
	service.EXPECT().List(mock.Anything, mock.MatchedBy(func(input activityservice.ListInput) bool {
		return input.UserID == meID && input.GroupID == groupID && input.Limit == 25 && input.Cursor == nil
	})).Return(activityservice.ListOutput{Page: domainactivity.FeedPage{
		Items:      []domainactivity.FeedItem{sampleItem()},
		NextCursor: &domainactivity.Cursor{CreatedAt: nextCreatedAt, ID: nextCursor},
	}}, nil)

	handler := newHandler(t, service, newAuth(t))

	var body activityapi.ListActivitiesResponseBody
	resp := apitest.DoJSON(t, handler, http.MethodGet, "/v1/activity?group_id="+groupID.String()+"&limit=25", nil, &body, apitest.WithHeader("Authorization", "Bearer unit-token"))
	require.Equal(t, http.StatusOK, resp.StatusCode)

	encoded, err := sharedapi.EncodeCursor(map[string]string{
		"created_at": nextCreatedAt.UTC().Format(time.RFC3339Nano),
		"id":         nextCursor.String(),
	})
	require.NoError(t, err)
	require.Empty(t, cmp.Diff(activityapi.ListActivitiesResponseBody{
		Activities: []activityapi.ActivityBody{sampleActivityBody()},
		NextCursor: &encoded,
	}, body))
}

func TestActivityRoutes_ListFromOthers(t *testing.T) {
	t.Parallel()

	service := activityapi.NewServiceMock(t)
	service.EXPECT().List(mock.Anything, mock.MatchedBy(func(input activityservice.ListInput) bool {
		return input.UserID == meID && input.FromOthers
	})).Return(activityservice.ListOutput{Page: domainactivity.FeedPage{
		Items: []domainactivity.FeedItem{sampleItem()},
	}}, nil)

	handler := newHandler(t, service, newAuth(t))

	var body activityapi.ListActivitiesResponseBody
	resp := apitest.DoJSON(t, handler, http.MethodGet, "/v1/activity?from_others=true", nil, &body, apitest.WithHeader("Authorization", "Bearer unit-token"))
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.Empty(t, cmp.Diff(activityapi.ListActivitiesResponseBody{
		Activities: []activityapi.ActivityBody{sampleActivityBody()},
	}, body))
}

// A subject id with no row left is a placeholder a claim merged away before the
// migration, or a person whose row cannot be read: the payload carries no name,
// so the response shows the neutral word the clients use.
func TestActivityRoutes_ListNamesAnUnknownSubjectSomeone(t *testing.T) {
	t.Parallel()

	subjectID := uuid.MustParse("0195df03-b401-7000-8000-000000030009")
	item := sampleItem()
	item.SubjectPerson = nil
	item.Payload.SubjectPersonID = &subjectID

	service := activityapi.NewServiceMock(t)
	service.EXPECT().List(mock.Anything, mock.Anything).Return(activityservice.ListOutput{Page: domainactivity.FeedPage{
		Items: []domainactivity.FeedItem{item},
	}}, nil)

	handler := newHandler(t, service, newAuth(t))

	var body activityapi.ListActivitiesResponseBody
	resp := apitest.DoJSON(t, handler, http.MethodGet, "/v1/activity", nil, &body, apitest.WithHeader("Authorization", "Bearer unit-token"))
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.Len(t, body.Activities, 1)
	require.Equal(t, persontransport.Person{
		ID:            subjectID.String(),
		Name:          "Someone",
		IsPlaceholder: true,
	}, *body.Activities[0].Payload.SubjectPerson)
}

func TestActivityRoutes_ListRejectsBadCursor(t *testing.T) {
	t.Parallel()

	service := activityapi.NewServiceMock(t)
	handler := newHandler(t, service, newAuth(t))

	var body sharedapi.ErrorModel
	resp := apitest.DoJSON(t, handler, http.MethodGet, "/v1/activity?cursor=not-a-cursor", nil, &body, apitest.WithHeader("Authorization", "Bearer unit-token"))
	require.Equal(t, http.StatusUnprocessableEntity, resp.StatusCode)
	require.Empty(t, cmp.Diff(sharedapi.ErrorModel{
		Status: http.StatusUnprocessableEntity,
		Title:  "Unprocessable Entity",
		Detail: "cursor is invalid",
		Key:    sharedapi.ErrorKeyInvalidRequest,
	}, body))
}

func TestActivityRoutes_ListOmitsSubjectExpense(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name string
		item domainactivity.FeedItem
	}{
		{
			name: "conversion activity",
			item: func() domainactivity.FeedItem {
				item := sampleItem()
				item.Kind = domainactivity.KindCurrencyConverted
				item.SubjectExpense = nil
				return item
			}(),
		},
		{
			name: "inaccessible subject",
			item: func() domainactivity.FeedItem {
				item := sampleItem()
				item.SubjectExpense = nil
				return item
			}(),
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			service := activityapi.NewServiceMock(t)
			service.EXPECT().List(mock.Anything, mock.Anything).Return(activityservice.ListOutput{Page: domainactivity.FeedPage{
				Items: []domainactivity.FeedItem{tt.item},
			}}, nil)

			handler := newHandler(t, service, newAuth(t))

			var body map[string]any
			resp := apitest.DoJSON(t, handler, http.MethodGet, "/v1/activity", nil, &body, apitest.WithHeader("Authorization", "Bearer unit-token"))
			require.Equal(t, http.StatusOK, resp.StatusCode)
			activities, ok := body["activities"].([]any)
			require.True(t, ok)
			require.Len(t, activities, 1)
			first, ok := activities[0].(map[string]any)
			require.True(t, ok)
			_, present := first["subject_expense"]
			require.False(t, present)
		})
	}
}

func TestActivityRoutes_UnreadCount(t *testing.T) {
	t.Parallel()

	service := activityapi.NewServiceMock(t)
	service.EXPECT().UnreadCount(mock.Anything, activityservice.UnreadCountInput{UserID: meID}).Return(activityservice.UnreadCountOutput{Count: 4}, nil)

	handler := newHandler(t, service, newAuth(t))

	var body activityapi.UnreadCountResponseBody
	resp := apitest.DoJSON(t, handler, http.MethodGet, "/v1/activity/unread-count", nil, &body, apitest.WithHeader("Authorization", "Bearer unit-token"))
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.Empty(t, cmp.Diff(activityapi.UnreadCountResponseBody{Count: 4}, body))
}

func TestActivityRoutes_MarkRead(t *testing.T) {
	t.Parallel()

	service := activityapi.NewServiceMock(t)
	service.EXPECT().MarkRead(mock.Anything, activityservice.MarkReadInput{
		UserID: meID, ActivityIDs: []uuid.UUID{activityID},
	}).Return(nil)

	handler := newHandler(t, service, newAuth(t))

	resp := apitest.DoJSON(t, handler, http.MethodPost, "/v1/activity/read", map[string]any{
		"activity_ids": []string{activityID.String()},
	}, nil, apitest.WithHeader("Authorization", "Bearer unit-token"))
	require.Equal(t, http.StatusNoContent, resp.StatusCode)
}

func TestActivityRoutes_ExpenseHistory(t *testing.T) {
	t.Parallel()

	t.Run("visible expense", func(t *testing.T) {
		t.Parallel()

		service := activityapi.NewServiceMock(t)
		service.EXPECT().ExpenseHistory(mock.Anything, activityservice.ExpenseHistoryInput{UserID: meID, ExpenseID: expenseID}).Return(activityservice.ExpenseHistoryOutput{
			Activities: []domainactivity.FeedItem{sampleItem()},
		}, nil)

		handler := newHandler(t, service, newAuth(t))

		var body activityapi.ExpenseHistoryResponseBody
		resp := apitest.DoJSON(t, handler, http.MethodGet, "/v1/expenses/"+expenseID.String()+"/history", nil, &body, apitest.WithHeader("Authorization", "Bearer unit-token"))
		require.Equal(t, http.StatusOK, resp.StatusCode)
		require.Empty(t, cmp.Diff(activityapi.ExpenseHistoryResponseBody{Activities: []activityapi.ActivityBody{sampleActivityBody()}}, body))
	})

	t.Run("invisible expense looks missing", func(t *testing.T) {
		t.Parallel()

		service := activityapi.NewServiceMock(t)
		service.EXPECT().ExpenseHistory(mock.Anything, mock.Anything).Return(activityservice.ExpenseHistoryOutput{}, domainactivity.ErrExpenseNotFound)

		handler := newHandler(t, service, newAuth(t))

		var body sharedapi.ErrorModel
		resp := apitest.DoJSON(t, handler, http.MethodGet, "/v1/expenses/"+expenseID.String()+"/history", nil, &body, apitest.WithHeader("Authorization", "Bearer unit-token"))
		require.Equal(t, http.StatusNotFound, resp.StatusCode)
		require.Empty(t, cmp.Diff(sharedapi.ErrorModel{
			Status: http.StatusNotFound,
			Title:  "Not Found",
			Detail: "expense not found",
			Key:    sharedapi.ErrorKeyNotFound,
		}, body))
	})
}

func emailPtr(value string) *string {
	return &value
}
