package expenses_test

import (
	"bytes"
	"fmt"
	"io"
	"mime/multipart"
	"net/http"
	"testing"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"github.com/google/go-cmp/cmp"
	"github.com/google/uuid"
	domaincategory "github.com/pl3lee/chipin/api/internal/domain/category"
	domainexpense "github.com/pl3lee/chipin/api/internal/domain/expense"
	domainmoney "github.com/pl3lee/chipin/api/internal/domain/money"
	domainsplit "github.com/pl3lee/chipin/api/internal/domain/split"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	authservice "github.com/pl3lee/chipin/api/internal/service/auth"
	expenseservice "github.com/pl3lee/chipin/api/internal/service/expense"
	"github.com/pl3lee/chipin/api/internal/transport/httpapi/apitest"
	expensesapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/expenses"
	expensetransport "github.com/pl3lee/chipin/api/internal/transport/httpapi/expensetransport"
	persontransport "github.com/pl3lee/chipin/api/internal/transport/httpapi/persontransport"
	sharedapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/shared"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"
)

var (
	alex = domainuser.User{ID: uuid.MustParse("0195df03-b401-7000-8000-00000000a001"), Name: "Alex Rivera", Email: "alex@example.com", HasIdentity: true}
	sam  = domainuser.User{ID: uuid.MustParse("0195df03-b401-7000-8000-00000000a002"), Name: "Sam Chen", Email: "sam@example.com", HasIdentity: true}
)

// The URL version of the sample receipt file "receipt.png": the digest of the
// stored reference, independent of the expense's updated_at.
const receiptFileVersion = "fcee47250a8a8f4f049efbf27d3001a4956487c47720812ee92877d95b68192d"

func uid(value byte) uuid.UUID {
	var id uuid.UUID
	id[0] = 0x01
	id[6] = 0x70
	id[15] = value

	return id
}

func sampleExpense() domainexpense.Expense {
	created := time.Date(2026, time.November, 20, 10, 0, 0, 0, time.UTC)

	return domainexpense.Expense{
		ID:                  uid(1),
		Kind:                domainexpense.KindExpense,
		GroupID:             uid(2),
		GroupName:           "Home",
		Description:         "Dinner at Lupa",
		Category:            domaincategory.Dining,
		Currency:            domainmoney.Currency("USD"),
		TotalMinor:          8420,
		SplitMethod:         domainsplit.MethodEqual,
		Date:                time.Date(2026, time.November, 20, 0, 0, 0, 0, time.UTC),
		Notes:               "yum",
		Payers:              []domainexpense.Payer{{Person: alex, PaidMinor: 8420}},
		Shares:              []domainexpense.Share{{Person: alex, OwedMinor: 4210}, {Person: sam, OwedMinor: 4210}},
		Items:               []domainexpense.Item{{ID: uid(3), Name: "Pasta", AmountMinor: 2400, People: []domainuser.User{alex}}},
		Repeat:              domainexpense.RepeatMonthly,
		RecurringScheduleID: uid(4),
		ReceiptPath:         "receipt.png",
		ReceiptContentType:  "image/png",
		CommentCount:        2,
		MyEffectMinor:       4210,
		CreatedBy:           alex,
		UpdatedBy:           sam,
		CreatedAt:           created,
		UpdatedAt:           created,
	}
}

func expectedExpenseBody() expensetransport.Expense {
	groupID := uid(2).String()
	scheduleID := uid(4).String()
	receiptURL := "/v1/expenses/" + uid(1).String() + "/receipt?v=" + receiptFileVersion

	return expensetransport.Expense{
		ID:                  uid(1).String(),
		Kind:                "expense",
		GroupID:             &groupID,
		GroupName:           "Home",
		Description:         "Dinner at Lupa",
		Category:            "dining",
		Currency:            "USD",
		TotalMinor:          8420,
		Date:                "2026-11-20",
		Notes:               "yum",
		SplitMethod:         "equal",
		ExtrasMinor:         0,
		Payers:              []expensetransport.Payer{{Person: person(alex), PaidMinor: 8420}},
		Shares:              []expensetransport.Share{{Person: person(alex), OwedMinor: 4210}, {Person: person(sam), OwedMinor: 4210}},
		Items:               []expensetransport.Item{{ID: uid(3).String(), Name: "Pasta", AmountMinor: 2400, PersonIDs: []string{alex.ID.String()}}},
		Repeat:              "monthly",
		RecurringScheduleID: &scheduleID,
		ReceiptURL:          &receiptURL,
		CommentCount:        2,
		MyEffectMinor:       4210,
		CreatedBy:           person(alex),
		UpdatedBy:           person(sam),
		CreatedAt:           "2026-11-20T10:00:00Z",
		UpdatedAt:           "2026-11-20T10:00:00Z",
		DeletedAt:           nil,
	}
}

func person(user domainuser.User) persontransport.Person {
	return persontransport.New(user)
}

func newHandler(t *testing.T, service expensesapi.ExpenseService, authService sharedapi.AuthService) http.Handler {
	t.Helper()

	return apitest.NewHumaHandler(func(api huma.API) {
		expensesapi.RegisterRoutes(api, authService, service)
	})
}

func expectAuthenticated(authService *sharedapi.AuthServiceMock, user domainuser.User) {
	authService.EXPECT().Authenticate(mock.Anything, authservice.AuthenticateInput{SessionToken: "unit-token"}).Return(authservice.AuthenticateOutput{User: user}, nil)
}

func TestGetExpenseReturnsFullBody(t *testing.T) {
	t.Parallel()

	authService := sharedapi.NewAuthServiceMock(t)
	service := expensesapi.NewExpenseServiceMock(t)
	expectAuthenticated(authService, alex)
	service.EXPECT().GetExpense(mock.Anything, expenseservice.GetExpenseInput{Actor: alex, ExpenseID: uid(1)}).Return(sampleExpense(), nil)

	handler := newHandler(t, service, authService)

	var body expensetransport.Expense
	resp := apitest.DoJSON(t, handler, http.MethodGet, "/v1/expenses/"+uid(1).String(), nil, &body, apitest.WithHeader("Authorization", "Bearer unit-token"))
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.Empty(t, cmp.Diff(expectedExpenseBody(), body))
}

func TestGetExpenseNotFound(t *testing.T) {
	t.Parallel()

	authService := sharedapi.NewAuthServiceMock(t)
	service := expensesapi.NewExpenseServiceMock(t)
	expectAuthenticated(authService, alex)
	service.EXPECT().GetExpense(mock.Anything, mock.Anything).Return(domainexpense.Expense{}, domainexpense.ErrExpenseNotFound)

	handler := newHandler(t, service, authService)

	var body sharedapi.ErrorModel
	resp := apitest.DoJSON(t, handler, http.MethodGet, "/v1/expenses/"+uid(9).String(), nil, &body, apitest.WithHeader("Authorization", "Bearer unit-token"))
	require.Equal(t, http.StatusNotFound, resp.StatusCode)
	require.Empty(t, cmp.Diff(sharedapi.ErrorModel{
		Status: http.StatusNotFound,
		Title:  "Not Found",
		Detail: "expense not found",
		Key:    sharedapi.ErrorKeyNotFound,
	}, body))
}

func TestListExpenses(t *testing.T) {
	t.Parallel()

	authService := sharedapi.NewAuthServiceMock(t)
	service := expensesapi.NewExpenseServiceMock(t)
	expectAuthenticated(authService, alex)
	sample := sampleExpense()
	cursor := domainexpense.Cursor{Date: sample.Date, CreatedAt: sample.CreatedAt, ID: sample.ID}
	nextCursor, encodeErr := domainexpense.EncodeListCursor(cursor)
	require.NoError(t, encodeErr)
	service.EXPECT().ListExpenses(mock.Anything, mock.MatchedBy(func(input expenseservice.ListExpensesInput) bool {
		return input.Actor.ID == alex.ID &&
			input.Query.GroupID == uid(2) &&
			input.Query.PersonID == sam.ID &&
			input.Query.Search == "dinner" &&
			input.Query.Category == domaincategory.Dining &&
			input.Query.Kind == domainexpense.KindExpense &&
			input.Query.IncludeDeleted &&
			input.Query.Limit == 10 &&
			input.Query.FromDate.Equal(time.Date(2026, time.November, 1, 0, 0, 0, 0, time.UTC)) &&
			input.Query.ToDate.Equal(time.Date(2026, time.November, 30, 0, 0, 0, 0, time.UTC))
	})).Return(domainexpense.Page{Expenses: []domainexpense.Expense{sample}, NextCursor: &cursor}, nil)

	handler := newHandler(t, service, authService)

	var body expensesapi.ListExpensesResponseBody
	path := fmt.Sprintf("/v1/expenses?group_id=%s&person_id=%s&q=dinner&category=dining&kind=expense&date_from=2026-11-01&date_to=2026-11-30&include_deleted=true&limit=10", uid(2), sam.ID)
	resp := apitest.DoJSON(t, handler, http.MethodGet, path, nil, &body, apitest.WithHeader("Authorization", "Bearer unit-token"))
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.Empty(t, cmp.Diff(expensesapi.ListExpensesResponseBody{
		Expenses:   []expensetransport.Expense{expectedExpenseBody()},
		NextCursor: &nextCursor,
	}, body))
}

func TestListExpensesDefaultsLimitAndCursorRoundTrip(t *testing.T) {
	t.Parallel()

	authService := sharedapi.NewAuthServiceMock(t)
	service := expensesapi.NewExpenseServiceMock(t)
	expectAuthenticated(authService, alex)

	var capturedCursor *domainexpense.Cursor
	service.EXPECT().ListExpenses(mock.Anything, mock.MatchedBy(func(input expenseservice.ListExpensesInput) bool {
		capturedCursor = input.Query.Cursor
		return input.Query.Limit == 50 && input.Query.Cursor != nil
	})).Return(domainexpense.Page{Expenses: []domainexpense.Expense{}}, nil)

	handler := newHandler(t, service, authService)
	first, err := domainexpense.EncodeListCursor(domainexpense.Cursor{
		Date:      time.Date(2026, time.November, 20, 0, 0, 0, 0, time.UTC),
		CreatedAt: time.Date(2026, time.November, 20, 10, 0, 0, 0, time.UTC),
		ID:        uid(1),
	})
	require.NoError(t, err)

	var body expensesapi.ListExpensesResponseBody
	resp := apitest.DoJSON(t, handler, http.MethodGet, "/v1/expenses?cursor="+first, nil, &body, apitest.WithHeader("Authorization", "Bearer unit-token"))
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.NotNil(t, capturedCursor)
	require.Equal(t, uid(1), capturedCursor.ID)
	require.Equal(t, time.Date(2026, time.November, 20, 0, 0, 0, 0, time.UTC), capturedCursor.Date)
	require.Equal(t, []expensetransport.Expense{}, body.Expenses)
	require.Nil(t, body.NextCursor)
}

func TestListExpensesRejectsInvalidQuery(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name   string
		path   string
		detail string
	}{
		{name: "limit", path: "/v1/expenses?limit=0", detail: "limit must be between 1 and 200"},
		{name: "group id", path: "/v1/expenses?group_id=nope", detail: "group_id must be a uuid"},
		{name: "person id", path: "/v1/expenses?person_id=nope", detail: "person_id must be a uuid"},
		{name: "category", path: "/v1/expenses?category=pizza", detail: "category is not a known category"},
		{name: "kind", path: "/v1/expenses?kind=refund", detail: "kind must be expense, payment or conversion"},
		{name: "date from", path: "/v1/expenses?date_from=20-11-2026", detail: "date_from must be a date in YYYY-MM-DD"},
		{name: "date from after date to", path: "/v1/expenses?date_from=2026-12-01&date_to=2026-11-01", detail: "date_from must be on or before date_to"},
		{name: "cursor", path: "/v1/expenses?cursor=not-a-cursor", detail: "cursor is invalid"},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			authService := sharedapi.NewAuthServiceMock(t)
			service := expensesapi.NewExpenseServiceMock(t)
			expectAuthenticated(authService, alex)

			handler := newHandler(t, service, authService)

			var body sharedapi.ErrorModel
			resp := apitest.DoJSON(t, handler, http.MethodGet, tt.path, nil, &body, apitest.WithHeader("Authorization", "Bearer unit-token"))
			require.Equal(t, http.StatusUnprocessableEntity, resp.StatusCode)
			require.Empty(t, cmp.Diff(sharedapi.ErrorModel{
				Status: http.StatusUnprocessableEntity,
				Title:  "Unprocessable Entity",
				Detail: tt.detail,
				Key:    sharedapi.ErrorKeyInvalidRequest,
			}, body))
		})
	}
}

func TestCreateExpense(t *testing.T) {
	t.Parallel()

	authService := sharedapi.NewAuthServiceMock(t)
	service := expensesapi.NewExpenseServiceMock(t)
	expectAuthenticated(authService, alex)
	service.EXPECT().CreateExpense(mock.Anything, mock.MatchedBy(func(input expenseservice.CreateExpenseInput) bool {
		return input.Actor.ID == alex.ID &&
			!input.ViaAgent &&
			input.Expense.GroupID == uid(2) &&
			input.Expense.Description == "Dinner at Lupa" &&
			input.Expense.TotalMinor == 8420 &&
			input.Expense.Category == domaincategory.Dining &&
			input.Expense.Currency == domainmoney.Currency("USD") &&
			input.Expense.Date.Equal(time.Date(2026, time.November, 20, 0, 0, 0, 0, time.UTC)) &&
			input.Expense.Repeat == domainexpense.RepeatMonthly &&
			len(input.Expense.Payers) == 1 &&
			input.Expense.Payers[0].Person.ID == alex.ID &&
			input.Expense.Split.Method == domainsplit.MethodPercent &&
			input.Expense.Split.Participants[0].Value == "50"
	})).Return(sampleExpense(), nil)

	handler := newHandler(t, service, authService)

	groupID := uid(2).String()
	request := expensetransport.Input{
		GroupID:     &groupID,
		Description: "Dinner at Lupa",
		Category:    "dining",
		Currency:    "usd",
		TotalMinor:  8420,
		Date:        "2026-11-20",
		Notes:       "yum",
		Payers:      []expensetransport.PayerInput{{PersonID: alex.ID.String(), PaidMinor: 8420}},
		Split: expensetransport.SplitInput{
			Method: "percent",
			Participants: []expensetransport.ParticipantInput{
				{PersonID: alex.ID.String(), Value: "50"},
				{PersonID: sam.ID.String(), Value: "50"},
			},
		},
		Repeat: "monthly",
	}
	var body expensetransport.Expense
	resp := apitest.DoJSON(t, handler, http.MethodPost, "/v1/expenses", request, &body, apitest.WithHeader("Authorization", "Bearer unit-token"))
	require.Equal(t, http.StatusCreated, resp.StatusCode)
	require.Empty(t, cmp.Diff(expectedExpenseBody(), body))
}

func TestCreateExpenseSplitError(t *testing.T) {
	t.Parallel()

	authService := sharedapi.NewAuthServiceMock(t)
	service := expensesapi.NewExpenseServiceMock(t)
	expectAuthenticated(authService, alex)
	service.EXPECT().CreateExpense(mock.Anything, mock.Anything).Return(domainexpense.Expense{}, fmt.Errorf("%w: %w", domainexpense.ErrInvalidSplit, fmt.Errorf("%w add up to 99.5, not 100", domainsplit.ErrPercentTotal)))

	handler := newHandler(t, service, authService)

	request := map[string]any{
		"description": "Dinner",
		"currency":    "USD",
		"total_minor": 8420,
		"date":        "2026-11-20",
		"payers":      []map[string]any{{"person_id": alex.ID.String(), "paid_minor": 8420}},
		"split":       map[string]any{"method": "equal", "participants": []map[string]any{{"person_id": alex.ID.String()}}},
	}
	var body sharedapi.ErrorModel
	resp := apitest.DoJSON(t, handler, http.MethodPost, "/v1/expenses", request, &body, apitest.WithHeader("Authorization", "Bearer unit-token"))
	require.Equal(t, http.StatusUnprocessableEntity, resp.StatusCode)
	require.Empty(t, cmp.Diff(sharedapi.ErrorModel{
		Status: http.StatusUnprocessableEntity,
		Title:  "Unprocessable Entity",
		Detail: "split percents add up to 99.5, not 100",
		Key:    sharedapi.ErrorKeyInvalidRequest,
	}, body))
}

func TestCreateExpensePersonNotInGroup(t *testing.T) {
	t.Parallel()

	authService := sharedapi.NewAuthServiceMock(t)
	service := expensesapi.NewExpenseServiceMock(t)
	expectAuthenticated(authService, alex)
	service.EXPECT().CreateExpense(mock.Anything, mock.Anything).Return(domainexpense.Expense{}, &domainexpense.PersonNotInGroupError{PersonName: "Grandma"})

	handler := newHandler(t, service, authService)

	request := map[string]any{
		"group_id":    uid(2).String(),
		"description": "Dinner",
		"currency":    "USD",
		"total_minor": 1000,
		"date":        "2026-11-20",
		"payers":      []map[string]any{{"person_id": alex.ID.String(), "paid_minor": 1000}},
		"split":       map[string]any{"method": "equal", "participants": []map[string]any{{"person_id": alex.ID.String()}}},
	}
	var body sharedapi.ErrorModel
	resp := apitest.DoJSON(t, handler, http.MethodPost, "/v1/expenses", request, &body, apitest.WithHeader("Authorization", "Bearer unit-token"))
	require.Equal(t, http.StatusUnprocessableEntity, resp.StatusCode)
	require.Empty(t, cmp.Diff(sharedapi.ErrorModel{
		Status: http.StatusUnprocessableEntity,
		Title:  "Unprocessable Entity",
		Detail: "Grandma is not a current member of this group",
		Key:    sharedapi.ErrorKeyInvalidRequest,
	}, body))
}

func TestDeleteExpense(t *testing.T) {
	t.Parallel()

	authService := sharedapi.NewAuthServiceMock(t)
	service := expensesapi.NewExpenseServiceMock(t)
	expectAuthenticated(authService, alex)
	service.EXPECT().DeleteExpense(mock.Anything, expenseservice.DeleteExpenseInput{Actor: alex, ExpenseID: uid(1)}).Return(sampleExpense(), nil)

	handler := newHandler(t, service, authService)

	resp := apitest.DoJSON(t, handler, http.MethodDelete, "/v1/expenses/"+uid(1).String(), nil, nil, apitest.WithHeader("Authorization", "Bearer unit-token"))
	require.Equal(t, http.StatusNoContent, resp.StatusCode)
}

func TestPreviewExpense(t *testing.T) {
	t.Parallel()

	authService := sharedapi.NewAuthServiceMock(t)
	service := expensesapi.NewExpenseServiceMock(t)
	expectAuthenticated(authService, alex)
	service.EXPECT().PreviewExpense(mock.Anything, mock.MatchedBy(func(input expenseservice.PreviewExpenseInput) bool {
		return input.Actor.ID == alex.ID && input.ExpenseID == uid(9)
	})).Return(expenseservice.PreviewExpenseOutput{Expense: domainexpense.Expense{Shares: []domainexpense.Share{
		{Person: alex, OwedMinor: 4210},
		{Person: sam, OwedMinor: 4210},
	}}}, nil)

	handler := newHandler(t, service, authService)

	request := map[string]any{
		"description": "Dinner",
		"currency":    "USD",
		"total_minor": 8420,
		"date":        "2026-11-20",
		"payers":      []map[string]any{{"person_id": alex.ID.String(), "paid_minor": 8420}},
		"split":       map[string]any{"method": "equal", "participants": []map[string]any{{"person_id": alex.ID.String()}, {"person_id": sam.ID.String()}}},
	}
	var body expensesapi.PreviewExpenseResponseBody
	resp := apitest.DoJSON(t, handler, http.MethodPost, "/v1/expenses/preview?expense_id="+uid(9).String(), request, &body, apitest.WithHeader("Authorization", "Bearer unit-token"))
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.Empty(t, cmp.Diff(expensesapi.PreviewExpenseResponseBody{Shares: []expensesapi.PreviewShareBody{
		{PersonID: alex.ID.String(), OwedMinor: 4210},
		{PersonID: sam.ID.String(), OwedMinor: 4210},
	}}, body))
}

func TestComments(t *testing.T) {
	t.Parallel()

	authService := sharedapi.NewAuthServiceMock(t)
	service := expensesapi.NewExpenseServiceMock(t)
	expectAuthenticated(authService, alex)
	created := time.Date(2026, time.November, 20, 11, 0, 0, 0, time.UTC)
	comment := domainexpense.Comment{ID: uid(7), ExpenseID: uid(1), Author: sam, Body: "I paid the tip", CreatedAt: created}
	service.EXPECT().ListComments(mock.Anything, expenseservice.ListCommentsInput{Actor: alex, ExpenseID: uid(1)}).Return([]domainexpense.Comment{comment}, nil)
	service.EXPECT().AddComment(mock.Anything, expenseservice.AddCommentInput{Actor: alex, ExpenseID: uid(1), Body: "thanks"}).Return(comment, nil)
	service.EXPECT().DeleteComment(mock.Anything, expenseservice.DeleteCommentInput{Actor: alex, ExpenseID: uid(1), CommentID: uid(7)}).Return(nil)

	handler := newHandler(t, service, authService)
	expected := expensesapi.CommentBody{ID: uid(7).String(), Author: person(sam), Body: "I paid the tip", CreatedAt: "2026-11-20T11:00:00Z"}

	var listBody expensesapi.ListCommentsResponseBody
	resp := apitest.DoJSON(t, handler, http.MethodGet, "/v1/expenses/"+uid(1).String()+"/comments", nil, &listBody, apitest.WithHeader("Authorization", "Bearer unit-token"))
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.Empty(t, cmp.Diff(expensesapi.ListCommentsResponseBody{Comments: []expensesapi.CommentBody{expected}}, listBody))

	var addBody expensesapi.CommentBody
	resp = apitest.DoJSON(t, handler, http.MethodPost, "/v1/expenses/"+uid(1).String()+"/comments", map[string]string{"body": "thanks"}, &addBody, apitest.WithHeader("Authorization", "Bearer unit-token"))
	require.Equal(t, http.StatusCreated, resp.StatusCode)
	require.Empty(t, cmp.Diff(expected, addBody))

	resp = apitest.DoJSON(t, handler, http.MethodDelete, "/v1/expenses/"+uid(1).String()+"/comments/"+uid(7).String(), nil, nil, apitest.WithHeader("Authorization", "Bearer unit-token"))
	require.Equal(t, http.StatusNoContent, resp.StatusCode)
}

func TestDeleteCommentNotAuthor(t *testing.T) {
	t.Parallel()

	authService := sharedapi.NewAuthServiceMock(t)
	service := expensesapi.NewExpenseServiceMock(t)
	expectAuthenticated(authService, alex)
	service.EXPECT().DeleteComment(mock.Anything, mock.Anything).Return(domainexpense.ErrCommentNotAuthor)

	handler := newHandler(t, service, authService)

	var body sharedapi.ErrorModel
	resp := apitest.DoJSON(t, handler, http.MethodDelete, "/v1/expenses/"+uid(1).String()+"/comments/"+uid(7).String(), nil, &body, apitest.WithHeader("Authorization", "Bearer unit-token"))
	require.Equal(t, http.StatusNotFound, resp.StatusCode)
	require.Empty(t, cmp.Diff(sharedapi.ErrorModel{
		Status: http.StatusNotFound,
		Title:  "Not Found",
		Detail: "comment not found",
		Key:    sharedapi.ErrorKeyNotFound,
	}, body))
}

func TestPutReceipt(t *testing.T) {
	t.Parallel()

	authService := sharedapi.NewAuthServiceMock(t)
	service := expensesapi.NewExpenseServiceMock(t)
	expectAuthenticated(authService, alex)
	service.EXPECT().SetReceipt(mock.Anything, mock.MatchedBy(func(input expenseservice.SetReceiptInput) bool {
		return input.Actor.ID == alex.ID && input.ExpenseID == uid(1) && bytes.Equal(input.Data, []byte("not-really-a-png"))
	})).Return(sampleExpense(), nil)

	handler := newHandler(t, service, authService)

	var payload bytes.Buffer
	writer := multipart.NewWriter(&payload)
	part, err := writer.CreateFormFile("file", "receipt.png")
	require.NoError(t, err)
	_, err = part.Write([]byte("not-really-a-png"))
	require.NoError(t, err)
	require.NoError(t, writer.Close())

	resp := apitest.DoRaw(t, handler, http.MethodPut, "/v1/expenses/"+uid(1).String()+"/receipt", &payload,
		apitest.WithHeader("Content-Type", writer.FormDataContentType()),
		apitest.WithHeader("Authorization", "Bearer unit-token"))
	require.Equal(t, http.StatusOK, resp.StatusCode)
	body := apitest.DecodeJSON[expensetransport.Expense](t, resp)
	require.Empty(t, cmp.Diff(expectedExpenseBody(), body))
}

func TestPutReceiptTooLarge(t *testing.T) {
	t.Parallel()

	authService := sharedapi.NewAuthServiceMock(t)
	service := expensesapi.NewExpenseServiceMock(t)
	expectAuthenticated(authService, alex)

	handler := newHandler(t, service, authService)

	var payload bytes.Buffer
	writer := multipart.NewWriter(&payload)
	part, err := writer.CreateFormFile("file", "receipt.pdf")
	require.NoError(t, err)
	_, err = part.Write(bytes.Repeat([]byte("a"), 10<<20+1))
	require.NoError(t, err)
	require.NoError(t, writer.Close())

	resp := apitest.DoRaw(t, handler, http.MethodPut, "/v1/expenses/"+uid(1).String()+"/receipt", &payload,
		apitest.WithHeader("Content-Type", writer.FormDataContentType()),
		apitest.WithHeader("Authorization", "Bearer unit-token"))
	require.Equal(t, http.StatusRequestEntityTooLarge, resp.StatusCode)
}

func TestGetReceiptStreamsFile(t *testing.T) {
	t.Parallel()

	authService := sharedapi.NewAuthServiceMock(t)
	service := expensesapi.NewExpenseServiceMock(t)
	expectAuthenticated(authService, alex)
	service.EXPECT().OpenReceipt(mock.Anything, expenseservice.OpenReceiptInput{Actor: alex, ExpenseID: uid(1)}).Return(expenseservice.ReceiptFile{
		ContentType: "image/png",
		Reader:      io.NopCloser(bytes.NewReader([]byte("png-bytes"))),
	}, nil)

	handler := newHandler(t, service, authService)

	resp := apitest.DoRaw(t, handler, http.MethodGet, "/v1/expenses/"+uid(1).String()+"/receipt", nil, apitest.WithHeader("Authorization", "Bearer unit-token"))
	defer func() { require.NoError(t, resp.Body.Close()) }()
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.Equal(t, "image/png", resp.Header.Get("Content-Type"))
	data, err := io.ReadAll(resp.Body)
	require.NoError(t, err)
	require.Equal(t, []byte("png-bytes"), data)
}

func TestGetExpenseRejectsMalformedID(t *testing.T) {
	t.Parallel()

	authService := sharedapi.NewAuthServiceMock(t)
	service := expensesapi.NewExpenseServiceMock(t)
	expectAuthenticated(authService, alex)

	handler := newHandler(t, service, authService)

	var body sharedapi.ErrorModel
	resp := apitest.DoJSON(t, handler, http.MethodGet, "/v1/expenses/not-a-uuid", nil, &body, apitest.WithHeader("Authorization", "Bearer unit-token"))
	require.Equal(t, http.StatusUnprocessableEntity, resp.StatusCode)
	require.Empty(t, cmp.Diff(sharedapi.ErrorModel{
		Status: http.StatusUnprocessableEntity,
		Title:  "Unprocessable Entity",
		Detail: "validation failed: ExpenseID failed uuid_rfc4122",
		Key:    sharedapi.ErrorKeyInvalidRequest,
	}, body))
}

func TestPreviewExpenseAcceptsNullGroup(t *testing.T) {
	t.Parallel()

	authService := sharedapi.NewAuthServiceMock(t)
	service := expensesapi.NewExpenseServiceMock(t)
	expectAuthenticated(authService, alex)
	service.EXPECT().PreviewExpense(mock.Anything, mock.MatchedBy(func(input expenseservice.PreviewExpenseInput) bool {
		return input.Actor.ID == alex.ID && input.Expense.GroupID == uuid.Nil
	})).Return(expenseservice.PreviewExpenseOutput{Expense: domainexpense.Expense{Shares: []domainexpense.Share{{Person: alex, OwedMinor: 4210}}}}, nil)

	handler := newHandler(t, service, authService)

	request := map[string]any{
		"group_id":    nil,
		"description": "Dinner",
		"currency":    "USD",
		"total_minor": 4210,
		"date":        "2026-11-20",
		"payers":      []map[string]any{{"person_id": alex.ID.String(), "paid_minor": 4210}},
		"split":       map[string]any{"method": "equal", "participants": []map[string]any{{"person_id": alex.ID.String()}}},
	}
	var body expensesapi.PreviewExpenseResponseBody
	resp := apitest.DoJSON(t, handler, http.MethodPost, "/v1/expenses/preview", request, &body, apitest.WithHeader("Authorization", "Bearer unit-token"))
	require.Equal(t, http.StatusOK, resp.StatusCode)
}

func sampleDeletedExpense() domainexpense.Expense {
	deleted := sampleExpense()
	deleted.DeletedAt = time.Date(2026, time.November, 21, 9, 0, 0, 0, time.UTC)
	deleted.UpdatedAt = deleted.DeletedAt

	return deleted
}

func expectedDeletedExpenseBody() expensetransport.Expense {
	body := expectedExpenseBody()
	deletedAt := "2026-11-21T09:00:00Z"
	receiptURL := "/v1/expenses/" + uid(1).String() + "/receipt?v=" + receiptFileVersion
	body.ReceiptURL = &receiptURL
	body.UpdatedAt = deletedAt
	body.DeletedAt = &deletedAt

	return body
}

func TestGetDeletedExpenseReturnsBody(t *testing.T) {
	t.Parallel()

	authService := sharedapi.NewAuthServiceMock(t)
	service := expensesapi.NewExpenseServiceMock(t)
	expectAuthenticated(authService, alex)
	service.EXPECT().GetExpense(mock.Anything, expenseservice.GetExpenseInput{Actor: alex, ExpenseID: uid(1)}).Return(sampleDeletedExpense(), nil)

	handler := newHandler(t, service, authService)

	var body expensetransport.Expense
	resp := apitest.DoJSON(t, handler, http.MethodGet, "/v1/expenses/"+uid(1).String(), nil, &body, apitest.WithHeader("Authorization", "Bearer unit-token"))
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.Empty(t, cmp.Diff(expectedDeletedExpenseBody(), body))
}

func TestUpdateDeletedExpenseConflict(t *testing.T) {
	t.Parallel()

	authService := sharedapi.NewAuthServiceMock(t)
	service := expensesapi.NewExpenseServiceMock(t)
	expectAuthenticated(authService, alex)
	service.EXPECT().UpdateExpense(mock.Anything, mock.Anything).Return(domainexpense.Expense{}, fmt.Errorf("update expense: %w", domainexpense.ErrExpenseDeleted))

	handler := newHandler(t, service, authService)

	request := map[string]any{
		"group_id":    uid(2).String(),
		"description": "Dinner at Lupa",
		"category":    "dining",
		"currency":    "USD",
		"total_minor": 8420,
		"date":        "2026-11-20",
		"payers":      []map[string]any{{"person_id": alex.ID.String(), "paid_minor": 8420}},
		"split":       map[string]any{"method": "equal", "participants": []map[string]any{{"person_id": alex.ID.String()}}},
	}
	var body sharedapi.ErrorModel
	resp := apitest.DoJSON(t, handler, http.MethodPut, "/v1/expenses/"+uid(1).String(), request, &body, apitest.WithHeader("Authorization", "Bearer unit-token"))
	require.Equal(t, http.StatusConflict, resp.StatusCode)
	require.Empty(t, cmp.Diff(sharedapi.ErrorModel{
		Status: http.StatusConflict,
		Title:  "Conflict",
		Detail: "this expense is deleted; restore it first",
		Key:    sharedapi.ErrorKeyInvalidRequest,
	}, body))
}

func TestUpdateStaleExpenseConflict(t *testing.T) {
	t.Parallel()

	authService := sharedapi.NewAuthServiceMock(t)
	service := expensesapi.NewExpenseServiceMock(t)
	expectAuthenticated(authService, alex)
	service.EXPECT().UpdateExpense(mock.Anything, mock.MatchedBy(func(input expenseservice.UpdateExpenseInput) bool {
		return input.ExpectedUpdatedAt != nil && input.ExpectedUpdatedAt.Equal(time.Date(2026, time.November, 20, 12, 0, 0, 123456000, time.UTC))
	})).Return(domainexpense.Expense{}, fmt.Errorf("update expense: %w", domainexpense.ErrExpenseChanged))

	handler := newHandler(t, service, authService)

	request := map[string]any{
		"group_id":            uid(2).String(),
		"description":         "Dinner at Lupa",
		"category":            "dining",
		"currency":            "USD",
		"total_minor":         8420,
		"date":                "2026-11-20",
		"expected_updated_at": "2026-11-20T12:00:00.123456Z",
		"payers":              []map[string]any{{"person_id": alex.ID.String(), "paid_minor": 8420}},
		"split":               map[string]any{"method": "equal", "participants": []map[string]any{{"person_id": alex.ID.String()}}},
	}
	var body sharedapi.ErrorModel
	resp := apitest.DoJSON(t, handler, http.MethodPut, "/v1/expenses/"+uid(1).String(), request, &body, apitest.WithHeader("Authorization", "Bearer unit-token"))
	require.Equal(t, http.StatusConflict, resp.StatusCode)
	require.Empty(t, cmp.Diff(sharedapi.ErrorModel{
		Status: http.StatusConflict,
		Title:  "Conflict",
		Detail: "this expense changed after you saved it",
		Key:    sharedapi.ErrorKeyInvalidRequest,
	}, body))
}

func TestDeleteDeletedExpenseConflict(t *testing.T) {
	t.Parallel()

	authService := sharedapi.NewAuthServiceMock(t)
	service := expensesapi.NewExpenseServiceMock(t)
	expectAuthenticated(authService, alex)
	service.EXPECT().DeleteExpense(mock.Anything, mock.Anything).Return(domainexpense.Expense{}, domainexpense.ErrExpenseDeleted)

	handler := newHandler(t, service, authService)

	var body sharedapi.ErrorModel
	resp := apitest.DoJSON(t, handler, http.MethodDelete, "/v1/expenses/"+uid(1).String(), nil, &body, apitest.WithHeader("Authorization", "Bearer unit-token"))
	require.Equal(t, http.StatusConflict, resp.StatusCode)
	require.Empty(t, cmp.Diff(sharedapi.ErrorModel{
		Status: http.StatusConflict,
		Title:  "Conflict",
		Detail: "this expense is deleted; restore it first",
		Key:    sharedapi.ErrorKeyInvalidRequest,
	}, body))
}

func TestAddCommentOnDeletedExpenseConflict(t *testing.T) {
	t.Parallel()

	authService := sharedapi.NewAuthServiceMock(t)
	service := expensesapi.NewExpenseServiceMock(t)
	expectAuthenticated(authService, alex)
	service.EXPECT().AddComment(mock.Anything, mock.Anything).Return(domainexpense.Comment{}, domainexpense.ErrExpenseDeleted)

	handler := newHandler(t, service, authService)

	var body sharedapi.ErrorModel
	resp := apitest.DoJSON(t, handler, http.MethodPost, "/v1/expenses/"+uid(1).String()+"/comments", map[string]string{"body": "hello"}, &body, apitest.WithHeader("Authorization", "Bearer unit-token"))
	require.Equal(t, http.StatusConflict, resp.StatusCode)
	require.Empty(t, cmp.Diff(sharedapi.ErrorModel{
		Status: http.StatusConflict,
		Title:  "Conflict",
		Detail: "this expense is deleted; restore it first",
		Key:    sharedapi.ErrorKeyInvalidRequest,
	}, body))
}

func TestGetDeletedExpenseComments(t *testing.T) {
	t.Parallel()

	authService := sharedapi.NewAuthServiceMock(t)
	service := expensesapi.NewExpenseServiceMock(t)
	expectAuthenticated(authService, alex)
	created := time.Date(2026, time.November, 20, 11, 0, 0, 0, time.UTC)
	comment := domainexpense.Comment{ID: uid(7), ExpenseID: uid(1), Author: sam, Body: "still here", CreatedAt: created}
	service.EXPECT().ListComments(mock.Anything, expenseservice.ListCommentsInput{Actor: alex, ExpenseID: uid(1)}).Return([]domainexpense.Comment{comment}, nil)

	handler := newHandler(t, service, authService)

	var body expensesapi.ListCommentsResponseBody
	resp := apitest.DoJSON(t, handler, http.MethodGet, "/v1/expenses/"+uid(1).String()+"/comments", nil, &body, apitest.WithHeader("Authorization", "Bearer unit-token"))
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.Empty(t, cmp.Diff(expensesapi.ListCommentsResponseBody{Comments: []expensesapi.CommentBody{{
		ID:        uid(7).String(),
		Author:    person(sam),
		Body:      "still here",
		CreatedAt: "2026-11-20T11:00:00Z",
	}}}, body))
}

func TestGetDeletedExpenseReceipt(t *testing.T) {
	t.Parallel()

	authService := sharedapi.NewAuthServiceMock(t)
	service := expensesapi.NewExpenseServiceMock(t)
	expectAuthenticated(authService, alex)
	service.EXPECT().OpenReceipt(mock.Anything, expenseservice.OpenReceiptInput{Actor: alex, ExpenseID: uid(1)}).Return(expenseservice.ReceiptFile{
		ContentType: "image/png",
		Reader:      io.NopCloser(bytes.NewReader([]byte("png-bytes"))),
	}, nil)

	handler := newHandler(t, service, authService)

	resp := apitest.DoRaw(t, handler, http.MethodGet, "/v1/expenses/"+uid(1).String()+"/receipt", nil, apitest.WithHeader("Authorization", "Bearer unit-token"))
	defer func() { require.NoError(t, resp.Body.Close()) }()
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.Equal(t, "image/png", resp.Header.Get("Content-Type"))
	data, err := io.ReadAll(resp.Body)
	require.NoError(t, err)
	require.Equal(t, []byte("png-bytes"), data)
}

func TestClaimItemRoute(t *testing.T) {
	t.Parallel()

	authService := sharedapi.NewAuthServiceMock(t)
	service := expensesapi.NewExpenseServiceMock(t)
	expectAuthenticated(authService, alex)
	service.EXPECT().SetItemClaim(mock.Anything, expenseservice.ClaimItemInput{
		Actor:     alex,
		ExpenseID: uid(1),
		ItemID:    uid(3),
		PersonID:  sam.ID,
		Claim:     true,
	}).Return(sampleExpense(), nil)

	handler := newHandler(t, service, authService)

	var body expensetransport.Expense
	path := "/v1/expenses/" + uid(1).String() + "/items/" + uid(3).String() + "/claims"
	resp := apitest.DoJSON(t, handler, http.MethodPost, path, expensesapi.ClaimItemRequestBody{PersonID: sam.ID.String()}, &body, apitest.WithHeader("Authorization", "Bearer unit-token"))
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.Empty(t, cmp.Diff(expectedExpenseBody(), body))
}

func TestUnclaimItemRoute(t *testing.T) {
	t.Parallel()

	authService := sharedapi.NewAuthServiceMock(t)
	service := expensesapi.NewExpenseServiceMock(t)
	expectAuthenticated(authService, alex)
	service.EXPECT().SetItemClaim(mock.Anything, expenseservice.ClaimItemInput{
		Actor:     alex,
		ExpenseID: uid(1),
		ItemID:    uid(3),
		PersonID:  sam.ID,
		Claim:     false,
	}).Return(sampleExpense(), nil)

	handler := newHandler(t, service, authService)

	var body expensetransport.Expense
	path := "/v1/expenses/" + uid(1).String() + "/items/" + uid(3).String() + "/claims/" + sam.ID.String()
	resp := apitest.DoJSON(t, handler, http.MethodDelete, path, nil, &body, apitest.WithHeader("Authorization", "Bearer unit-token"))
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.Empty(t, cmp.Diff(expectedExpenseBody(), body))
}

func TestClaimItemRouteRefusesUnknownItem(t *testing.T) {
	t.Parallel()

	authService := sharedapi.NewAuthServiceMock(t)
	service := expensesapi.NewExpenseServiceMock(t)
	expectAuthenticated(authService, alex)
	service.EXPECT().SetItemClaim(mock.Anything, mock.Anything).Return(domainexpense.Expense{}, domainexpense.ErrExpenseItemNotFound)

	handler := newHandler(t, service, authService)

	var body sharedapi.ErrorModel
	path := "/v1/expenses/" + uid(1).String() + "/items/" + uid(9).String() + "/claims"
	resp := apitest.DoJSON(t, handler, http.MethodPost, path, expensesapi.ClaimItemRequestBody{}, &body, apitest.WithHeader("Authorization", "Bearer unit-token"))
	require.Equal(t, http.StatusNotFound, resp.StatusCode)
	require.Empty(t, cmp.Diff(sharedapi.ErrorModel{
		Status: http.StatusNotFound,
		Title:  "Not Found",
		Detail: "item not found",
		Key:    sharedapi.ErrorKeyNotFound,
	}, body))
}

func TestCreateExpensePaymentCategoryOnExpense(t *testing.T) {
	t.Parallel()

	authService := sharedapi.NewAuthServiceMock(t)
	service := expensesapi.NewExpenseServiceMock(t)
	expectAuthenticated(authService, alex)
	_, validateErr := domainexpense.Input{
		Kind:        domainexpense.KindExpense,
		Description: "Dinner",
		Category:    domaincategory.Payment,
		Currency:    domainmoney.Currency("USD"),
		TotalMinor:  1000,
		Date:        time.Date(2026, time.November, 20, 0, 0, 0, 0, time.UTC),
		Payers:      []domainexpense.Payer{{Person: alex, PaidMinor: 1000}},
		Split: domainexpense.SplitInput{
			Method:       domainsplit.MethodEqual,
			Participants: []domainexpense.Participant{{PersonID: alex.ID}},
		},
	}.Validated()
	require.ErrorIs(t, validateErr, domainexpense.ErrInvalidCategory)
	service.EXPECT().CreateExpense(mock.Anything, mock.MatchedBy(func(input expenseservice.CreateExpenseInput) bool {
		return input.Expense.Kind == domainexpense.KindExpense && input.Expense.Category == domaincategory.Payment
	})).Return(domainexpense.Expense{}, validateErr)

	handler := newHandler(t, service, authService)
	request := expensetransport.Input{
		Description: "Dinner",
		Category:    "payment",
		Currency:    "USD",
		TotalMinor:  1000,
		Date:        "2026-11-20",
		Payers:      []expensetransport.PayerInput{{PersonID: alex.ID.String(), PaidMinor: 1000}},
		Split: expensetransport.SplitInput{
			Method:       "equal",
			Participants: []expensetransport.ParticipantInput{{PersonID: alex.ID.String()}},
		},
	}
	var body sharedapi.ErrorModel
	resp := apitest.DoJSON(t, handler, http.MethodPost, "/v1/expenses", request, &body, apitest.WithHeader("Authorization", "Bearer unit-token"))
	require.Equal(t, http.StatusUnprocessableEntity, resp.StatusCode)
	require.Empty(t, cmp.Diff(sharedapi.ErrorModel{
		Status: http.StatusUnprocessableEntity,
		Title:  "Unprocessable Entity",
		Detail: "category: payment is only for recorded payments, not for an expense",
		Key:    sharedapi.ErrorKeyInvalidRequest,
	}, body))
}
