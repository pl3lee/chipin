package expenses

import (
	"context"
	"io"
	"net/http"
	"strings"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"github.com/google/uuid"
	domainexpense "github.com/pl3lee/chipin/api/internal/domain/expense"
	"github.com/pl3lee/chipin/api/internal/errlog"
	"github.com/pl3lee/chipin/api/internal/gateway/receiptstore"
	expenseservice "github.com/pl3lee/chipin/api/internal/service/expense"
	expensetransport "github.com/pl3lee/chipin/api/internal/transport/httpapi/expensetransport"
	persontransport "github.com/pl3lee/chipin/api/internal/transport/httpapi/persontransport"
	sharedapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/shared"
)

type Handler struct {
	authService    sharedapi.AuthService
	expenseService ExpenseService
}

type ListExpensesResponseBody struct {
	Expenses   []expensetransport.Expense `json:"expenses"`
	NextCursor *string                    `json:"next_cursor"`
}

type PreviewExpenseResponseBody struct {
	Shares []PreviewShareBody `json:"shares"`
}

type PreviewShareBody struct {
	PersonID  string `json:"person_id"`
	OwedMinor int64  `json:"owed_minor"`
}

type CommentBody struct {
	ID        string                 `json:"id"`
	Author    persontransport.Person `json:"author"`
	Body      string                 `json:"body"`
	CreatedAt string                 `json:"created_at"`
}

type ListCommentsResponseBody struct {
	Comments []CommentBody `json:"comments"`
}

type CommentRequestBody struct {
	Body string `json:"body"`
}

type ListExpensesInput struct {
	Authorization        string `header:"Authorization"`
	GroupID              string `query:"group_id"`
	PersonID             string `query:"person_id"`
	Q                    string `query:"q"`
	Category             string `query:"category"`
	Kind                 string `query:"kind"`
	DateFrom             string `query:"date_from"`
	DateTo               string `query:"date_to"`
	IncludeDeleted       bool   `query:"include_deleted"`
	PrioritizeItemClaims bool   `query:"prioritize_item_claims"`
	Cursor               string `query:"cursor"`
	Limit                string `query:"limit"`
}

type ListExpensesOutput struct {
	Body ListExpensesResponseBody
}

type CreateExpenseInput struct {
	Authorization string `header:"Authorization"`
	Body          expensetransport.Input
}

type CreateExpenseOutput struct {
	Body expensetransport.Expense
}

type GetExpenseInput struct {
	Authorization string `header:"Authorization"`
	ExpenseID     string `path:"expenseId" apicheck:"required,uuid_not_nil"`
}

type GetExpenseOutput struct {
	Body expensetransport.Expense
}

type UpdateExpenseInput struct {
	Authorization string `header:"Authorization"`
	ExpenseID     string `path:"expenseId" apicheck:"required,uuid_not_nil"`
	Body          expensetransport.Input
}

type UpdateExpenseOutput struct {
	Body expensetransport.Expense
}

type DeleteExpenseInput struct {
	Authorization string `header:"Authorization"`
	ExpenseID     string `path:"expenseId" apicheck:"required,uuid_not_nil"`
}

type DeleteExpenseOutput struct{}

type RestoreExpenseInput struct {
	Authorization string `header:"Authorization"`
	ExpenseID     string `path:"expenseId" apicheck:"required,uuid_not_nil"`
}

type RestoreExpenseOutput struct {
	Body expensetransport.Expense
}

type PreviewExpenseInput struct {
	Authorization string `header:"Authorization"`
	ExpenseID     string `query:"expense_id"`
	Body          expensetransport.Input
}

type PreviewExpenseOutput struct {
	Body PreviewExpenseResponseBody
}

type ListCommentsInput struct {
	Authorization string `header:"Authorization"`
	ExpenseID     string `path:"expenseId" apicheck:"required,uuid_not_nil"`
}

type ListCommentsOutput struct {
	Body ListCommentsResponseBody
}

type AddCommentInput struct {
	Authorization string `header:"Authorization"`
	ExpenseID     string `path:"expenseId" apicheck:"required,uuid_not_nil"`
	Body          CommentRequestBody
}

type AddCommentOutput struct {
	Body CommentBody
}

type DeleteCommentInput struct {
	Authorization string `header:"Authorization"`
	ExpenseID     string `path:"expenseId" apicheck:"required,uuid_not_nil"`
	CommentID     string `path:"commentId" apicheck:"required,uuid_not_nil"`
}

type DeleteCommentOutput struct{}

type ClaimItemRequestBody struct {
	PersonID string `json:"person_id,omitempty"`
	Everyone bool   `json:"everyone,omitempty"`
}

type ClaimItemInput struct {
	Authorization string `header:"Authorization"`
	ExpenseID     string `path:"expenseId" apicheck:"required,uuid_not_nil"`
	ItemID        string `path:"itemId" apicheck:"required,uuid_not_nil"`
	Body          ClaimItemRequestBody
}

type ClaimItemOutput struct {
	Body expensetransport.Expense
}

type UnclaimItemInput struct {
	Authorization string `header:"Authorization"`
	ExpenseID     string `path:"expenseId" apicheck:"required,uuid_not_nil"`
	ItemID        string `path:"itemId" apicheck:"required,uuid_not_nil"`
	PersonID      string `path:"personId" apicheck:"required,uuid_not_nil"`
}

type UnclaimItemOutput struct {
	Body expensetransport.Expense
}

type ReceiptForm struct {
	File huma.FormFile `form:"file"`
}

type PutReceiptInput struct {
	Authorization string `header:"Authorization"`
	ExpenseID     string `path:"expenseId" apicheck:"required,uuid_not_nil"`
	RawBody       huma.MultipartFormFiles[ReceiptForm]
}

type PutReceiptOutput struct {
	Body expensetransport.Expense
}

type GetReceiptInput struct {
	Authorization string `header:"Authorization"`
	ExpenseID     string `path:"expenseId" apicheck:"required,uuid_not_nil"`
}

type DeleteReceiptInput struct {
	Authorization string `header:"Authorization"`
	ExpenseID     string `path:"expenseId" apicheck:"required,uuid_not_nil"`
}

type DeleteReceiptOutput struct{}

func RegisterRoutes(api huma.API, authService sharedapi.AuthService, expenseService ExpenseService) {
	h := Handler{authService: authService, expenseService: expenseService}
	huma.Get(api, "/v1/expenses", h.listExpenses, sharedapi.WithOpenAPIExample(sharedapi.OpenAPIExample{
		Parameters: map[string]any{"group_id": "019d37b7-0001-7aaa-8aaa-000000000002", "limit": "50"},
		Response:   map[string]any{"expenses": []any{}, "next_cursor": nil},
	}))
	huma.Post(api, "/v1/expenses", h.createExpense, createdOperation)
	huma.Post(api, "/v1/expenses/preview", h.previewExpense)
	huma.Get(api, "/v1/expenses/{expenseId}", h.getExpense)
	huma.Put(api, "/v1/expenses/{expenseId}", h.updateExpense)
	huma.Delete(api, "/v1/expenses/{expenseId}", h.deleteExpense)
	huma.Post(api, "/v1/expenses/{expenseId}/restore", h.restoreExpense)
	huma.Get(api, "/v1/expenses/{expenseId}/comments", h.listComments)
	huma.Post(api, "/v1/expenses/{expenseId}/comments", h.addComment, createdOperation)
	huma.Delete(api, "/v1/expenses/{expenseId}/comments/{commentId}", h.deleteComment)
	huma.Post(api, "/v1/expenses/{expenseId}/items/{itemId}/claims", h.claimItem)
	huma.Post(api, "/v1/expenses/{expenseId}/item-claims/confirm", h.confirmItemClaims)
	huma.Delete(api, "/v1/expenses/{expenseId}/items/{itemId}/claims/{personId}", h.unclaimItem)
	huma.Put(api, "/v1/expenses/{expenseId}/receipt", h.putReceipt)
	huma.Get(api, "/v1/expenses/{expenseId}/receipt", h.getReceipt)
	huma.Delete(api, "/v1/expenses/{expenseId}/receipt", h.deleteReceipt)
}

func createdOperation(operation *huma.Operation) {
	operation.DefaultStatus = http.StatusCreated
}

func (h Handler) listExpenses(ctx context.Context, input *ListExpensesInput) (*ListExpensesOutput, error) {
	authenticated, err := sharedapi.AuthenticateMixed(ctx, h.authService, input.Authorization)
	if err != nil {
		return nil, err
	}
	query, parseErr := parseListQuery(input)
	if parseErr != nil {
		return nil, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, parseErr.Error())
	}
	page, listErr := h.expenseService.ListExpenses(ctx, expenseservice.ListExpensesInput{Actor: authenticated.User, Query: query})
	if listErr != nil {
		return nil, expenseError(ctx, listErr)
	}
	body := ListExpensesResponseBody{Expenses: expensetransport.NewExpenses(page.Expenses)}
	if page.NextCursor != nil {
		encoded, encodeErr := domainexpense.EncodeListCursor(*page.NextCursor)
		if encodeErr != nil {
			return nil, sharedapi.InternalError(ctx, encodeErr)
		}
		body.NextCursor = &encoded
	}

	return &ListExpensesOutput{Body: body}, nil
}

func (h Handler) createExpense(ctx context.Context, input *CreateExpenseInput) (*CreateExpenseOutput, error) {
	authenticated, err := sharedapi.AuthenticateMixed(ctx, h.authService, input.Authorization)
	if err != nil {
		return nil, err
	}
	domainInput, parseErr := input.Body.ToDomain()
	if parseErr != nil {
		return nil, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, parseErr.Error())
	}
	created, createErr := h.expenseService.CreateExpense(ctx, expenseservice.CreateExpenseInput{
		Actor:    authenticated.User,
		ViaAgent: authenticated.ViaAgent(),
		Expense:  domainInput,
	})
	if createErr != nil {
		return nil, expenseError(ctx, createErr)
	}

	return &CreateExpenseOutput{Body: expensetransport.NewExpense(created)}, nil
}

func (h Handler) getExpense(ctx context.Context, input *GetExpenseInput) (*GetExpenseOutput, error) {
	authenticated, err := sharedapi.AuthenticateMixed(ctx, h.authService, input.Authorization)
	if err != nil {
		return nil, err
	}
	if validateErr := sharedapi.ValidateStruct(input); validateErr != nil {
		return nil, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, validateErr.Error())
	}
	expenseID, parseErr := expensetransport.ExpenseID(input.ExpenseID)
	if parseErr != nil {
		return nil, sharedapi.NotFound(sharedapi.ErrorKeyNotFound, "expense not found")
	}
	found, getErr := h.expenseService.GetExpense(ctx, expenseservice.GetExpenseInput{Actor: authenticated.User, ExpenseID: expenseID})
	if getErr != nil {
		return nil, expenseError(ctx, getErr)
	}

	return &GetExpenseOutput{Body: expensetransport.NewExpense(found)}, nil
}

func (h Handler) updateExpense(ctx context.Context, input *UpdateExpenseInput) (*UpdateExpenseOutput, error) {
	authenticated, err := sharedapi.AuthenticateMixed(ctx, h.authService, input.Authorization)
	if err != nil {
		return nil, err
	}
	if validateErr := sharedapi.ValidateStruct(input); validateErr != nil {
		return nil, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, validateErr.Error())
	}
	expenseID, parseErr := expensetransport.ExpenseID(input.ExpenseID)
	if parseErr != nil {
		return nil, sharedapi.NotFound(sharedapi.ErrorKeyNotFound, "expense not found")
	}
	domainInput, bodyErr := input.Body.ToDomain()
	if bodyErr != nil {
		return nil, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, bodyErr.Error())
	}
	var expectedUpdatedAt *time.Time
	if input.Body.ExpectedUpdatedAt != nil {
		parsed, parseErr := time.Parse(time.RFC3339Nano, *input.Body.ExpectedUpdatedAt)
		if parseErr != nil {
			return nil, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, "expected_updated_at must be an RFC3339 timestamp")
		}
		expectedUpdatedAt = &parsed
	}
	updated, updateErr := h.expenseService.UpdateExpense(ctx, expenseservice.UpdateExpenseInput{
		Actor:             authenticated.User,
		ViaAgent:          authenticated.ViaAgent(),
		ExpenseID:         expenseID,
		Expense:           domainInput,
		ExpectedUpdatedAt: expectedUpdatedAt,
	})
	if updateErr != nil {
		return nil, expenseError(ctx, updateErr)
	}

	return &UpdateExpenseOutput{Body: expensetransport.NewExpense(updated)}, nil
}

func (h Handler) deleteExpense(ctx context.Context, input *DeleteExpenseInput) (*DeleteExpenseOutput, error) {
	authenticated, err := sharedapi.AuthenticateMixed(ctx, h.authService, input.Authorization)
	if err != nil {
		return nil, err
	}
	if validateErr := sharedapi.ValidateStruct(input); validateErr != nil {
		return nil, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, validateErr.Error())
	}
	expenseID, parseErr := expensetransport.ExpenseID(input.ExpenseID)
	if parseErr != nil {
		return nil, sharedapi.NotFound(sharedapi.ErrorKeyNotFound, "expense not found")
	}
	if _, deleteErr := h.expenseService.DeleteExpense(ctx, expenseservice.DeleteExpenseInput{
		Actor:     authenticated.User,
		ViaAgent:  authenticated.ViaAgent(),
		ExpenseID: expenseID,
	}); deleteErr != nil {
		return nil, expenseError(ctx, deleteErr)
	}

	return &DeleteExpenseOutput{}, nil
}

func (h Handler) restoreExpense(ctx context.Context, input *RestoreExpenseInput) (*RestoreExpenseOutput, error) {
	authenticated, err := sharedapi.AuthenticateMixed(ctx, h.authService, input.Authorization)
	if err != nil {
		return nil, err
	}
	if validateErr := sharedapi.ValidateStruct(input); validateErr != nil {
		return nil, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, validateErr.Error())
	}
	expenseID, parseErr := expensetransport.ExpenseID(input.ExpenseID)
	if parseErr != nil {
		return nil, sharedapi.NotFound(sharedapi.ErrorKeyNotFound, "expense not found")
	}
	restored, restoreErr := h.expenseService.RestoreExpense(ctx, expenseservice.RestoreExpenseInput{
		Actor:     authenticated.User,
		ViaAgent:  authenticated.ViaAgent(),
		ExpenseID: expenseID,
	})
	if restoreErr != nil {
		return nil, expenseError(ctx, restoreErr)
	}

	return &RestoreExpenseOutput{Body: expensetransport.NewExpense(restored)}, nil
}

func (h Handler) previewExpense(ctx context.Context, input *PreviewExpenseInput) (*PreviewExpenseOutput, error) {
	authenticated, err := sharedapi.AuthenticateMixed(ctx, h.authService, input.Authorization)
	if err != nil {
		return nil, err
	}
	expenseID, parseErr := queryUUID(input.ExpenseID, "expense_id")
	if parseErr != nil {
		return nil, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, parseErr.Error())
	}
	domainInput, parseErr := input.Body.ToDomain()
	if parseErr != nil {
		return nil, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, parseErr.Error())
	}
	preview, previewErr := h.expenseService.PreviewExpense(ctx, expenseservice.PreviewExpenseInput{Actor: authenticated.User, ExpenseID: expenseID, Expense: domainInput})
	if previewErr != nil {
		return nil, expenseError(ctx, previewErr)
	}
	body := PreviewExpenseResponseBody{Shares: make([]PreviewShareBody, 0, len(preview.Expense.Shares))}
	for _, share := range preview.Expense.Shares {
		body.Shares = append(body.Shares, PreviewShareBody{
			PersonID:  share.Person.ID.String(),
			OwedMinor: share.OwedMinor,
		})
	}

	return &PreviewExpenseOutput{Body: body}, nil
}

func (h Handler) listComments(ctx context.Context, input *ListCommentsInput) (*ListCommentsOutput, error) {
	authenticated, err := sharedapi.AuthenticateMixed(ctx, h.authService, input.Authorization)
	if err != nil {
		return nil, err
	}
	if validateErr := sharedapi.ValidateStruct(input); validateErr != nil {
		return nil, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, validateErr.Error())
	}
	expenseID, parseErr := expensetransport.ExpenseID(input.ExpenseID)
	if parseErr != nil {
		return nil, sharedapi.NotFound(sharedapi.ErrorKeyNotFound, "expense not found")
	}
	comments, listErr := h.expenseService.ListComments(ctx, expenseservice.ListCommentsInput{Actor: authenticated.User, ExpenseID: expenseID})
	if listErr != nil {
		return nil, expenseError(ctx, listErr)
	}
	body := ListCommentsResponseBody{Comments: make([]CommentBody, 0, len(comments))}
	for _, comment := range comments {
		body.Comments = append(body.Comments, newCommentBody(comment))
	}

	return &ListCommentsOutput{Body: body}, nil
}

func (h Handler) addComment(ctx context.Context, input *AddCommentInput) (*AddCommentOutput, error) {
	authenticated, err := sharedapi.AuthenticateMixed(ctx, h.authService, input.Authorization)
	if err != nil {
		return nil, err
	}
	if validateErr := sharedapi.ValidateStruct(input); validateErr != nil {
		return nil, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, validateErr.Error())
	}
	expenseID, parseErr := expensetransport.ExpenseID(input.ExpenseID)
	if parseErr != nil {
		return nil, sharedapi.NotFound(sharedapi.ErrorKeyNotFound, "expense not found")
	}
	comment, addErr := h.expenseService.AddComment(ctx, expenseservice.AddCommentInput{
		Actor:     authenticated.User,
		ViaAgent:  authenticated.ViaAgent(),
		ExpenseID: expenseID,
		Body:      input.Body.Body,
	})
	if addErr != nil {
		return nil, expenseError(ctx, addErr)
	}

	return &AddCommentOutput{Body: newCommentBody(comment)}, nil
}

func (h Handler) deleteComment(ctx context.Context, input *DeleteCommentInput) (*DeleteCommentOutput, error) {
	authenticated, err := sharedapi.AuthenticateMixed(ctx, h.authService, input.Authorization)
	if err != nil {
		return nil, err
	}
	if validateErr := sharedapi.ValidateStruct(input); validateErr != nil {
		return nil, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, validateErr.Error())
	}
	expenseID, parseErr := expensetransport.ExpenseID(input.ExpenseID)
	if parseErr != nil {
		return nil, sharedapi.NotFound(sharedapi.ErrorKeyNotFound, "expense not found")
	}
	commentID, commentErr := expensetransport.ExpenseID(input.CommentID)
	if commentErr != nil {
		return nil, sharedapi.NotFound(sharedapi.ErrorKeyNotFound, "comment not found")
	}
	if deleteErr := h.expenseService.DeleteComment(ctx, expenseservice.DeleteCommentInput{
		Actor:     authenticated.User,
		ExpenseID: expenseID,
		CommentID: commentID,
	}); deleteErr != nil {
		return nil, expenseError(ctx, deleteErr)
	}

	return &DeleteCommentOutput{}, nil
}

func (h Handler) claimItem(ctx context.Context, input *ClaimItemInput) (*ClaimItemOutput, error) {
	authenticated, err := sharedapi.AuthenticateMixed(ctx, h.authService, input.Authorization)
	if err != nil {
		return nil, err
	}
	if validateErr := sharedapi.ValidateStruct(input); validateErr != nil {
		return nil, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, validateErr.Error())
	}
	expenseID, itemID, idsErr := h.claimIDs(input.ExpenseID, input.ItemID)
	if idsErr != nil {
		return nil, idsErr
	}
	var personID uuid.UUID
	if raw := strings.TrimSpace(input.Body.PersonID); raw != "" {
		if input.Body.Everyone {
			return nil, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, "choose either person_id or everyone")
		}
		parsed, parseErr := uuid.Parse(raw)
		if parseErr != nil {
			return nil, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, "person_id must be a uuid")
		}
		personID = parsed
	}
	claimed, claimErr := h.expenseService.SetItemClaim(ctx, expenseservice.ClaimItemInput{
		Actor:     authenticated.User,
		ViaAgent:  authenticated.ViaAgent(),
		ExpenseID: expenseID,
		ItemID:    itemID,
		PersonID:  personID,
		Claim:     true,
		Everyone:  input.Body.Everyone,
	})
	if claimErr != nil {
		return nil, expenseError(ctx, claimErr)
	}

	return &ClaimItemOutput{Body: expensetransport.NewExpense(claimed)}, nil
}

func (h Handler) unclaimItem(ctx context.Context, input *UnclaimItemInput) (*UnclaimItemOutput, error) {
	authenticated, err := sharedapi.AuthenticateMixed(ctx, h.authService, input.Authorization)
	if err != nil {
		return nil, err
	}
	if validateErr := sharedapi.ValidateStruct(input); validateErr != nil {
		return nil, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, validateErr.Error())
	}
	expenseID, itemID, idsErr := h.claimIDs(input.ExpenseID, input.ItemID)
	if idsErr != nil {
		return nil, idsErr
	}
	personID, parseErr := uuid.Parse(input.PersonID)
	if parseErr != nil {
		return nil, sharedapi.NotFound(sharedapi.ErrorKeyNotFound, "person not found")
	}
	unclaimed, unclaimErr := h.expenseService.SetItemClaim(ctx, expenseservice.ClaimItemInput{
		Actor:     authenticated.User,
		ViaAgent:  authenticated.ViaAgent(),
		ExpenseID: expenseID,
		ItemID:    itemID,
		PersonID:  personID,
		Claim:     false,
	})
	if unclaimErr != nil {
		return nil, expenseError(ctx, unclaimErr)
	}

	return &UnclaimItemOutput{Body: expensetransport.NewExpense(unclaimed)}, nil
}

func (h Handler) confirmItemClaims(ctx context.Context, input *GetExpenseInput) (*struct{}, error) {
	authenticated, err := sharedapi.AuthenticateMixed(ctx, h.authService, input.Authorization)
	if err != nil {
		return nil, err
	}
	expenseID, err := expensetransport.ExpenseID(input.ExpenseID)
	if err != nil {
		return nil, sharedapi.NotFound(sharedapi.ErrorKeyNotFound, "expense not found")
	}
	if err := h.expenseService.ConfirmItemClaims(ctx, expenseservice.GetExpenseInput{Actor: authenticated.User, ExpenseID: expenseID}); err != nil {
		return nil, expenseError(ctx, err)
	}
	return &struct{}{}, nil
}

func (h Handler) claimIDs(rawExpenseID string, rawItemID string) (uuid.UUID, uuid.UUID, error) {
	expenseID, parseErr := expensetransport.ExpenseID(rawExpenseID)
	if parseErr != nil {
		return uuid.Nil, uuid.Nil, sharedapi.NotFound(sharedapi.ErrorKeyNotFound, "expense not found")
	}
	itemID, itemErr := expensetransport.ExpenseID(rawItemID)
	if itemErr != nil {
		return uuid.Nil, uuid.Nil, sharedapi.NotFound(sharedapi.ErrorKeyNotFound, "item not found")
	}

	return expenseID, itemID, nil
}

func (h Handler) putReceipt(ctx context.Context, input *PutReceiptInput) (*PutReceiptOutput, error) {
	authenticated, err := sharedapi.AuthenticateMixed(ctx, h.authService, input.Authorization)
	if err != nil {
		return nil, err
	}
	if validateErr := sharedapi.ValidateStruct(input); validateErr != nil {
		return nil, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, validateErr.Error())
	}
	expenseID, parseErr := expensetransport.ExpenseID(input.ExpenseID)
	if parseErr != nil {
		return nil, sharedapi.NotFound(sharedapi.ErrorKeyNotFound, "expense not found")
	}
	form := input.RawBody.Data()
	if form == nil || !form.File.IsSet {
		return nil, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, "file is required")
	}
	if form.File.Size > receiptstore.MaxBytes {
		return nil, expenseError(ctx, domainexpense.ErrReceiptTooLarge)
	}
	data, readErr := io.ReadAll(io.LimitReader(form.File, receiptstore.MaxBytes+1))
	if readErr != nil {
		return nil, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, "receipt file could not be read")
	}
	updated, setErr := h.expenseService.SetReceipt(ctx, expenseservice.SetReceiptInput{
		Actor:     authenticated.User,
		ExpenseID: expenseID,
		Data:      data,
	})
	if setErr != nil {
		return nil, expenseError(ctx, setErr)
	}

	return &PutReceiptOutput{Body: expensetransport.NewExpense(updated)}, nil
}

func (h Handler) getReceipt(ctx context.Context, input *GetReceiptInput) (*huma.StreamResponse, error) {
	authenticated, err := sharedapi.AuthenticateMixed(ctx, h.authService, input.Authorization)
	if err != nil {
		return nil, err
	}
	if validateErr := sharedapi.ValidateStruct(input); validateErr != nil {
		return nil, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, validateErr.Error())
	}
	expenseID, parseErr := expensetransport.ExpenseID(input.ExpenseID)
	if parseErr != nil {
		return nil, sharedapi.NotFound(sharedapi.ErrorKeyNotFound, "expense not found")
	}
	file, openErr := h.expenseService.OpenReceipt(ctx, expenseservice.OpenReceiptInput{Actor: authenticated.User, ExpenseID: expenseID})
	if openErr != nil {
		return nil, expenseError(ctx, openErr)
	}

	return &huma.StreamResponse{Body: func(humaContext huma.Context) {
		defer func() { _ = file.Reader.Close() }()
		humaContext.SetHeader("Content-Type", file.ContentType)
		humaContext.SetHeader("Cache-Control", "private, max-age=60")
		if _, copyErr := io.Copy(humaContext.BodyWriter(), file.Reader); copyErr != nil {
			errlog.LogInternalError(humaContext.Context(), copyErr)
		}
	}}, nil
}

func (h Handler) deleteReceipt(ctx context.Context, input *DeleteReceiptInput) (*DeleteReceiptOutput, error) {
	authenticated, err := sharedapi.AuthenticateMixed(ctx, h.authService, input.Authorization)
	if err != nil {
		return nil, err
	}
	if validateErr := sharedapi.ValidateStruct(input); validateErr != nil {
		return nil, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, validateErr.Error())
	}
	expenseID, parseErr := expensetransport.ExpenseID(input.ExpenseID)
	if parseErr != nil {
		return nil, sharedapi.NotFound(sharedapi.ErrorKeyNotFound, "expense not found")
	}
	if _, deleteErr := h.expenseService.DeleteReceipt(ctx, expenseservice.DeleteReceiptInput{Actor: authenticated.User, ExpenseID: expenseID}); deleteErr != nil {
		return nil, expenseError(ctx, deleteErr)
	}

	return &DeleteReceiptOutput{}, nil
}

func newCommentBody(comment domainexpense.Comment) CommentBody {
	return CommentBody{
		ID:        comment.ID.String(),
		Author:    persontransport.New(comment.Author),
		Body:      comment.Body,
		CreatedAt: comment.CreatedAt.Format(time.RFC3339),
	}
}
