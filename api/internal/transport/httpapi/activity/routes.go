package activity

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"github.com/google/uuid"
	domainactivity "github.com/pl3lee/chipin/api/internal/domain/activity"
	activityservice "github.com/pl3lee/chipin/api/internal/service/activity"
	persontransport "github.com/pl3lee/chipin/api/internal/transport/httpapi/persontransport"
	sharedapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/shared"
)

type Service interface {
	List(ctx context.Context, input activityservice.ListInput) (activityservice.ListOutput, error)
	UnreadCount(ctx context.Context, input activityservice.UnreadCountInput) (activityservice.UnreadCountOutput, error)
	MarkRead(ctx context.Context, input activityservice.MarkReadInput) error
	ExpenseHistory(ctx context.Context, input activityservice.ExpenseHistoryInput) (activityservice.ExpenseHistoryOutput, error)
}

type Handler struct {
	service     Service
	authService sharedapi.AuthService
}

type ActivityPayloadBody struct {
	ExpenseDescription string                  `json:"expense_description,omitempty"`
	TotalMinor         *int64                  `json:"total_minor,omitempty"`
	Currency           string                  `json:"currency,omitempty"`
	ChangedFields      []string                `json:"changed_fields,omitempty"`
	CommentBody        string                  `json:"comment_body,omitempty"`
	ItemName           string                  `json:"item_name,omitempty"`
	SubjectPerson      *persontransport.Person `json:"subject_person,omitempty"`
}

type SubjectExpenseBody struct {
	Currency   string `json:"currency"`
	TotalMinor int64  `json:"total_minor"`
	Kind       string `json:"kind" enum:"expense,payment"`
}

type ActivityBody struct {
	ID             string                  `json:"id"`
	Kind           string                  `json:"kind"`
	Actor          *persontransport.Person `json:"actor"`
	ViaAgent       bool                    `json:"via_agent"`
	GroupID        *string                 `json:"group_id"`
	GroupName      string                  `json:"group_name"`
	ExpenseID      *string                 `json:"expense_id"`
	Payload        ActivityPayloadBody     `json:"payload"`
	MyEffectMinor  int64                   `json:"my_effect_minor"`
	SubjectExpense *SubjectExpenseBody     `json:"subject_expense,omitempty"`
	CreatedAt      string                  `json:"created_at"`
	Read           bool                    `json:"read"`
}

type ListActivitiesResponseBody struct {
	Activities []ActivityBody `json:"activities"`
	NextCursor *string        `json:"next_cursor"`
}

type ListActivitiesInput struct {
	Authorization string `header:"Authorization"`
	GroupID       string `query:"group_id"`
	FromOthers    bool   `query:"from_others"`
	Cursor        string `query:"cursor"`
	Limit         string `query:"limit" apicheck:"omitempty,list_limit"`
}

type ListActivitiesOutput struct {
	Body ListActivitiesResponseBody
}

type UnreadCountResponseBody struct {
	Count int64 `json:"count"`
}

type UnreadCountInput struct {
	Authorization string `header:"Authorization"`
}

type UnreadCountOutput struct {
	Body UnreadCountResponseBody
}

type MarkReadRequestBody struct {
	ActivityIDs []string `json:"activity_ids,omitempty"`
}

type MarkReadInput struct {
	Authorization string `header:"Authorization"`
	Body          MarkReadRequestBody
}

type MarkReadOutput struct {
	Body struct{}
}

type ExpenseHistoryResponseBody struct {
	Activities []ActivityBody `json:"activities"`
}

type ExpenseHistoryInput struct {
	Authorization string `header:"Authorization"`
	ExpenseID     string `path:"expenseId" apicheck:"required,uuid_not_nil"`
}

type ExpenseHistoryOutput struct {
	Body ExpenseHistoryResponseBody
}

func RegisterRoutes(api huma.API, service Service, authService sharedapi.AuthService) {
	h := Handler{service: service, authService: authService}

	example := map[string]any{
		"id":              "019d37b7-0002-7aaa-8aaa-000000000030",
		"kind":            "expense_created",
		"actor":           map[string]any{"id": sharedapi.ExampleUserID, "name": "Alex Rivera", "email": "alex@example.com", "avatar_url": "", "is_placeholder": false},
		"via_agent":       false,
		"group_id":        "019d37b7-0001-7aaa-8aaa-000000000020",
		"group_name":      "Lisbon trip",
		"expense_id":      "019d37b7-0003-7aaa-8aaa-000000000040",
		"payload":         map[string]any{"expense_description": "Dinner at Lupa", "total_minor": 8420, "currency": "EUR"},
		"my_effect_minor": 4210,
		"created_at":      "2026-03-30T10:00:00Z",
		"read":            false,
	}

	huma.Get(api, "/v1/activity", h.listActivities, sharedapi.WithOpenAPIExample(sharedapi.OpenAPIExample{
		Parameters: map[string]any{"limit": "25"},
		Response: map[string]any{
			"activities":  []any{example},
			"next_cursor": nil,
		},
	}))
	huma.Get(api, "/v1/activity/unread-count", h.unreadCount, sharedapi.WithOpenAPIExample(sharedapi.OpenAPIExample{
		Response: map[string]any{"count": 3},
	}))
	markReadOperation := huma.Operation{
		Method:        http.MethodPost,
		Path:          "/v1/activity/read",
		DefaultStatus: http.StatusNoContent,
	}
	sharedapi.WithOpenAPIExample(sharedapi.OpenAPIExample{
		Request: map[string]any{"activity_ids": []string{"019d37b7-0002-7aaa-8aaa-000000000030"}},
	})(&markReadOperation)
	huma.Register(api, markReadOperation, h.markRead)
	huma.Get(api, "/v1/expenses/{expenseId}/history", h.expenseHistory, sharedapi.WithOpenAPIExample(sharedapi.OpenAPIExample{
		Parameters: map[string]any{"expenseId": "019d37b7-0003-7aaa-8aaa-000000000040"},
		Response:   map[string]any{"activities": []any{example}},
	}))
}

func (h Handler) listActivities(ctx context.Context, input *ListActivitiesInput) (*ListActivitiesOutput, error) {
	authenticated, err := sharedapi.AuthenticateMixed(ctx, h.authService, input.Authorization)
	if err != nil {
		return nil, err
	}
	if err := sharedapi.ValidateStruct(input); err != nil {
		return nil, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, err.Error())
	}

	query := activityservice.ListInput{UserID: authenticated.User.ID, FromOthers: input.FromOthers}
	if strings.TrimSpace(input.GroupID) != "" {
		groupID, parseErr := uuid.Parse(strings.TrimSpace(input.GroupID))
		if parseErr != nil {
			return nil, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, "group_id must be a UUID")
		}
		query.GroupID = groupID
	}
	if strings.TrimSpace(input.Cursor) != "" {
		cursor, decodeErr := decodeCursor(input.Cursor)
		if decodeErr != nil {
			return nil, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, "cursor is invalid")
		}
		query.Cursor = &cursor
	}
	if strings.TrimSpace(input.Limit) != "" {
		limit, parseErr := strconv.Atoi(strings.TrimSpace(input.Limit))
		if parseErr != nil || limit < 1 || limit > 100 {
			return nil, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, "limit must be between 1 and 100")
		}
		query.Limit = limit
	}

	result, listErr := h.service.List(ctx, query)
	if listErr != nil {
		return nil, mapError(ctx, listErr)
	}

	out := &ListActivitiesOutput{Body: ListActivitiesResponseBody{Activities: make([]ActivityBody, 0, len(result.Page.Items))}}
	for _, item := range result.Page.Items {
		out.Body.Activities = append(out.Body.Activities, newActivityBody(item))
	}
	if result.Page.NextCursor != nil {
		encoded, encodeErr := encodeCursor(*result.Page.NextCursor)
		if encodeErr != nil {
			return nil, sharedapi.InternalError(ctx, encodeErr)
		}
		out.Body.NextCursor = &encoded
	}

	return out, nil
}

func (h Handler) unreadCount(ctx context.Context, input *UnreadCountInput) (*UnreadCountOutput, error) {
	authenticated, err := sharedapi.AuthenticateMixed(ctx, h.authService, input.Authorization)
	if err != nil {
		return nil, err
	}

	result, countErr := h.service.UnreadCount(ctx, activityservice.UnreadCountInput{UserID: authenticated.User.ID})
	if countErr != nil {
		return nil, mapError(ctx, countErr)
	}

	return &UnreadCountOutput{Body: UnreadCountResponseBody{Count: result.Count}}, nil
}

func (h Handler) markRead(ctx context.Context, input *MarkReadInput) (*MarkReadOutput, error) {
	authenticated, err := sharedapi.AuthenticateMixed(ctx, h.authService, input.Authorization)
	if err != nil {
		return nil, err
	}

	activityIDs := make([]uuid.UUID, 0, len(input.Body.ActivityIDs))
	for _, rawID := range input.Body.ActivityIDs {
		activityID, parseErr := uuid.Parse(rawID)
		if parseErr != nil {
			return nil, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, "activity_ids must be UUIDs")
		}
		activityIDs = append(activityIDs, activityID)
	}

	if markErr := h.service.MarkRead(ctx, activityservice.MarkReadInput{
		UserID:      authenticated.User.ID,
		ActivityIDs: activityIDs,
	}); markErr != nil {
		return nil, mapError(ctx, markErr)
	}

	return &MarkReadOutput{}, nil
}

func (h Handler) expenseHistory(ctx context.Context, input *ExpenseHistoryInput) (*ExpenseHistoryOutput, error) {
	authenticated, err := sharedapi.AuthenticateMixed(ctx, h.authService, input.Authorization)
	if err != nil {
		return nil, err
	}
	if err := sharedapi.ValidateStruct(input); err != nil {
		return nil, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, err.Error())
	}

	expenseID, err := uuid.Parse(input.ExpenseID)
	if err != nil {
		return nil, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, "expense id must be a UUID")
	}

	result, historyErr := h.service.ExpenseHistory(ctx, activityservice.ExpenseHistoryInput{
		UserID:    authenticated.User.ID,
		ExpenseID: expenseID,
	})
	if historyErr != nil {
		return nil, mapError(ctx, historyErr)
	}

	activities := make([]ActivityBody, 0, len(result.Activities))
	for _, item := range result.Activities {
		activities = append(activities, newActivityBody(item))
	}

	return &ExpenseHistoryOutput{Body: ExpenseHistoryResponseBody{Activities: activities}}, nil
}

func newActivityBody(item domainactivity.FeedItem) ActivityBody {
	body := ActivityBody{
		ID:            item.ID.String(),
		Kind:          string(item.Kind),
		Actor:         persontransport.NewPtr(item.Actor),
		ViaAgent:      item.ViaAgent,
		GroupName:     item.GroupName,
		Payload:       newActivityPayloadBody(item),
		MyEffectMinor: item.MyEffectMinor,
		CreatedAt:     item.CreatedAt.UTC().Format(time.RFC3339),
		Read:          item.Read,
	}
	if item.GroupID != uuid.Nil {
		groupID := item.GroupID.String()
		body.GroupID = &groupID
	}
	if item.ExpenseID != uuid.Nil {
		expenseID := item.ExpenseID.String()
		body.ExpenseID = &expenseID
	}
	if item.SubjectExpense != nil {
		body.SubjectExpense = &SubjectExpenseBody{
			Currency:   item.SubjectExpense.Currency,
			TotalMinor: item.SubjectExpense.TotalMinor,
			Kind:       string(item.SubjectExpense.Kind),
		}
	}

	return body
}

func newActivityPayloadBody(item domainactivity.FeedItem) ActivityPayloadBody {
	payload := ActivityPayloadBody{
		ExpenseDescription: item.Payload.ExpenseDescription,
		TotalMinor:         item.Payload.TotalMinor,
		Currency:           item.Payload.Currency,
		ChangedFields:      item.Payload.ChangedFields,
		CommentBody:        item.Payload.CommentBody,
		ItemName:           item.Payload.ItemName,
	}

	switch {
	case item.SubjectPerson != nil:
		subject := persontransport.New(*item.SubjectPerson)
		payload.SubjectPerson = &subject
	case item.Payload.SubjectPersonID != nil:
		payload.SubjectPerson = &persontransport.Person{
			ID:            item.Payload.SubjectPersonID.String(),
			Name:          unknownPersonName,
			IsPlaceholder: true,
		}
	}

	return payload
}

// unknownPersonName is the word the clients fall back to when a person id has
// no row left to read.
const unknownPersonName = "Someone"

type cursorBody struct {
	CreatedAt string `json:"created_at"`
	ID        string `json:"id"`
}

func encodeCursor(cursor domainactivity.Cursor) (string, error) {
	return sharedapi.EncodeCursor(cursorBody{
		CreatedAt: cursor.CreatedAt.UTC().Format(time.RFC3339Nano),
		ID:        cursor.ID.String(),
	})
}

func decodeCursor(raw string) (domainactivity.Cursor, error) {
	body, err := sharedapi.DecodeCursor[cursorBody](raw)
	if err != nil {
		return domainactivity.Cursor{}, err
	}

	createdAt, err := time.Parse(time.RFC3339Nano, body.CreatedAt)
	if err != nil {
		return domainactivity.Cursor{}, fmt.Errorf("parse cursor created_at: %w", err)
	}
	id, err := uuid.Parse(body.ID)
	if err != nil {
		return domainactivity.Cursor{}, fmt.Errorf("parse cursor id: %w", err)
	}

	cursor := domainactivity.Cursor{CreatedAt: createdAt, ID: id}
	if !cursor.Valid() {
		return domainactivity.Cursor{}, errors.New("cursor is empty")
	}

	return cursor, nil
}

func mapError(ctx context.Context, err error) error {
	switch {
	case errors.Is(err, domainactivity.ErrExpenseNotFound):
		return sharedapi.NotFound(sharedapi.ErrorKeyNotFound, "expense not found")
	case errors.Is(err, domainactivity.ErrTooManyReadActivity):
		return sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, fmt.Sprintf("at most %d activities can be marked read at a time", activityservice.MaxReadIDs))
	default:
		return sharedapi.InternalError(ctx, err)
	}
}
