package expenses

import (
	"context"
	"fmt"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"github.com/google/uuid"
	sharedapi "github.com/pl3lee/chipin/api/internal/api/shared"
	domaincategory "github.com/pl3lee/chipin/api/internal/domain/category"
	domainexpense "github.com/pl3lee/chipin/api/internal/domain/expense"
	domainmoney "github.com/pl3lee/chipin/api/internal/domain/money"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	expenseservice "github.com/pl3lee/chipin/api/internal/service/expense"
)

const draftCollection = "/v1/groups/{groupId}/itemized-drafts"
const draftResource = draftCollection + "/{draftId}"

type draftHandler struct {
	auth    sharedapi.AuthService
	service *expenseservice.ItemizedDraftServiceImpl
}

func (h draftHandler) authenticate(ctx context.Context, authorization string, request any) (sharedapi.Principal, error) {
	principal, err := sharedapi.AuthenticateMixed(ctx, h.auth, authorization)
	if err != nil {
		return sharedapi.Principal{}, err
	}
	if err := sharedapi.ValidateStruct(request); err != nil {
		return sharedapi.Principal{}, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, err.Error())
	}
	return principal, nil
}

type DraftGroupRequest struct {
	Authorization string `header:"Authorization"`
	GroupID       string `path:"groupId" apicheck:"required,uuid_not_nil"`
}

type DraftResourceRequest struct {
	DraftGroupRequest
	DraftID string `path:"draftId" apicheck:"required,uuid_not_nil"`
}

type DraftItemRequest struct {
	DraftResourceRequest
	ItemID   string `path:"itemId" apicheck:"required,uuid_not_nil"`
	PersonID string `query:"person_id" apicheck:"omitempty,uuid_not_nil"`
}

type DraftPayer struct {
	PersonID  string `json:"person_id" format:"uuid"`
	PaidMinor int64  `json:"paid_minor"`
}

type DraftLineInput struct {
	ID          string `json:"id,omitempty" format:"uuid"`
	Name        string `json:"name"`
	AmountMinor int64  `json:"amount_minor"`
	Shared      bool   `json:"shared,omitempty"`
}

type DraftDetailsBody struct {
	Description    string           `json:"description"`
	Category       string           `json:"category,omitempty"`
	Currency       string           `json:"currency"`
	TotalMinor     int64            `json:"total_minor"`
	Date           string           `json:"date" format:"date"`
	Notes          string           `json:"notes,omitempty"`
	ParticipantIDs []string         `json:"participant_ids,omitempty"`
	Payers         []DraftPayer     `json:"payers,omitempty"`
	Items          []DraftLineInput `json:"items" minItems:"1"`
	ExtrasMinor    int64            `json:"extras_minor,omitempty"`
}

type CreateDraftRequest struct {
	DraftGroupRequest
	Body DraftDetailsBody
}

type UpdateDraftRequest struct {
	DraftResourceRequest
	Body struct {
		DraftDetailsBody
		Revision int64 `json:"revision" minimum:"1"`
	}
}

type CancelDraftRequest struct {
	DraftResourceRequest
	Revision int64 `query:"revision" minimum:"1"`
}

type ConfirmDraftRequest struct {
	DraftResourceRequest
	Body struct {
		Revision int64  `json:"revision" minimum:"1"`
		PersonID string `json:"person_id,omitempty" format:"uuid"`
	}
}

type FinishDraftRequest struct {
	DraftResourceRequest
	Body struct {
		Revision int64 `json:"revision" minimum:"1"`
	}
}

type DraftLineBody struct {
	ID          string   `json:"id"`
	Name        string   `json:"name"`
	AmountMinor int64    `json:"amount_minor"`
	Shared      bool     `json:"shared"`
	PersonIDs   []string `json:"person_ids" nullable:"false"`
}

type DraftBody struct {
	ID                 string             `json:"id"`
	GroupID            string             `json:"group_id"`
	CreatorID          string             `json:"creator_id"`
	PostedExpenseID    string             `json:"posted_expense_id,omitempty"`
	Description        string             `json:"description"`
	Category           string             `json:"category"`
	Currency           string             `json:"currency"`
	TotalMinor         int64              `json:"total_minor"`
	ExtrasMinor        int64              `json:"extras_minor"`
	Date               string             `json:"date"`
	Notes              string             `json:"notes"`
	Revision           int64              `json:"revision"`
	Payers             []DraftPayer       `json:"payers" nullable:"false"`
	Items              []DraftLineBody    `json:"items" nullable:"false"`
	AllocatedItemCount int                `json:"allocated_item_count"`
	ParticipantIDs     []string           `json:"participant_ids" nullable:"false"`
	ConfirmedPersonIDs []string           `json:"confirmed_person_ids" nullable:"false"`
	EstimatedShares    []PreviewShareBody `json:"estimated_shares" nullable:"false"`
}

type DraftOutput struct{ Body DraftBody }

type DraftListOutput struct {
	Body struct {
		Drafts []DraftBody `json:"drafts" nullable:"false"`
	}
}

func RegisterItemizedDraftRoutes(api huma.API, auth sharedapi.AuthService, service *expenseservice.ItemizedDraftServiceImpl) {
	h := draftHandler{auth: auth, service: service}
	huma.Get(api, draftCollection, h.list)
	huma.Post(api, draftCollection, h.create, createdOperation)
	huma.Get(api, draftResource, h.get)
	huma.Put(api, draftResource, h.update)
	huma.Delete(api, draftResource, h.cancel)
	huma.Put(api, draftResource+"/items/{itemId}/claim", h.claim)
	huma.Delete(api, draftResource+"/items/{itemId}/claim", h.unclaim)
	huma.Post(api, draftResource+"/confirm", h.confirm)
	huma.Post(api, draftResource+"/finish", h.finish)
}

func (h draftHandler) list(ctx context.Context, request *DraftGroupRequest) (*DraftListOutput, error) {
	principal, err := h.authenticate(ctx, request.Authorization, request)
	if err != nil {
		return nil, err
	}
	records, err := h.service.List(ctx, uuid.MustParse(request.GroupID), principal.User.ID)
	if err != nil {
		return nil, expenseError(ctx, err)
	}
	output := &DraftListOutput{}
	output.Body.Drafts = make([]DraftBody, 0, len(records))
	for _, record := range records {
		output.Body.Drafts = append(output.Body.Drafts, draftResponse(record))
	}
	return output, nil
}

func (h draftHandler) create(ctx context.Context, request *CreateDraftRequest) (*DraftOutput, error) {
	principal, err := h.authenticate(ctx, request.Authorization, request)
	if err != nil {
		return nil, err
	}
	details, err := parseDraft(request.Body, uuid.MustParse(request.GroupID))
	if err != nil {
		return nil, expenseError(ctx, err)
	}
	record, err := h.service.Create(ctx, expenseservice.DraftWriteInput{Actor: principal.User, ViaAgent: principal.ViaAgent(), Details: details})
	return draftResult(ctx, record, err)
}

func (h draftHandler) get(ctx context.Context, request *DraftResourceRequest) (*DraftOutput, error) {
	principal, err := h.authenticate(ctx, request.Authorization, request)
	if err != nil {
		return nil, err
	}
	record, err := h.service.Get(ctx, request.access(principal.User.ID))
	return draftResult(ctx, record, err)
}

func (h draftHandler) update(ctx context.Context, request *UpdateDraftRequest) (*DraftOutput, error) {
	principal, err := h.authenticate(ctx, request.Authorization, request)
	if err != nil {
		return nil, err
	}
	access := request.access(principal.User.ID)
	details, err := parseDraft(request.Body.DraftDetailsBody, access.GroupID)
	if err != nil {
		return nil, expenseError(ctx, err)
	}
	record, err := h.service.Update(ctx, access, details, request.Body.Revision)
	return draftResult(ctx, record, err)
}

func (h draftHandler) cancel(ctx context.Context, request *CancelDraftRequest) (*struct{}, error) {
	principal, err := h.authenticate(ctx, request.Authorization, request)
	if err != nil {
		return nil, err
	}
	if err := h.service.Cancel(ctx, request.access(principal.User.ID), request.Revision); err != nil {
		return nil, expenseError(ctx, err)
	}
	return &struct{}{}, nil
}

func (h draftHandler) claim(ctx context.Context, request *DraftItemRequest) (*DraftOutput, error) {
	return h.setClaim(ctx, request, true)
}

func (h draftHandler) unclaim(ctx context.Context, request *DraftItemRequest) (*DraftOutput, error) {
	return h.setClaim(ctx, request, false)
}

func (h draftHandler) setClaim(ctx context.Context, request *DraftItemRequest, claimed bool) (*DraftOutput, error) {
	principal, err := h.authenticate(ctx, request.Authorization, request)
	if err != nil {
		return nil, err
	}
	personID, err := optionalDraftID(request.PersonID)
	if err != nil {
		return nil, expenseError(ctx, err)
	}
	record, err := h.service.SetClaim(ctx, request.access(principal.User.ID), uuid.MustParse(request.ItemID), personID, claimed)
	return draftResult(ctx, record, err)
}

func (h draftHandler) confirm(ctx context.Context, request *ConfirmDraftRequest) (*DraftOutput, error) {
	principal, err := h.authenticate(ctx, request.Authorization, request)
	if err != nil {
		return nil, err
	}
	personID, err := optionalDraftID(request.Body.PersonID)
	if err != nil {
		return nil, expenseError(ctx, err)
	}
	record, err := h.service.Confirm(ctx, request.access(principal.User.ID), personID, request.Body.Revision)
	return draftResult(ctx, record, err)
}

func (h draftHandler) finish(ctx context.Context, request *FinishDraftRequest) (*DraftOutput, error) {
	principal, err := h.authenticate(ctx, request.Authorization, request)
	if err != nil {
		return nil, err
	}
	record, err := h.service.Finish(ctx, request.access(principal.User.ID), principal.User, request.Body.Revision, principal.ViaAgent())
	return draftResult(ctx, record, err)
}

func (r DraftResourceRequest) access(actorID uuid.UUID) expenseservice.DraftAccess {
	return expenseservice.DraftAccess{ActorID: actorID, GroupID: uuid.MustParse(r.GroupID), DraftID: uuid.MustParse(r.DraftID)}
}

func parseDraft(body DraftDetailsBody, groupID uuid.UUID) (domainexpense.ItemizedDraftInput, error) {
	date, err := time.Parse(time.DateOnly, body.Date)
	if err != nil {
		return domainexpense.ItemizedDraftInput{}, fmt.Errorf("%w must use YYYY-MM-DD", domainexpense.ErrInvalidDate)
	}
	draft := domainexpense.ItemizedDraftInput{
		GroupID: groupID, Description: body.Description, Category: domaincategory.ID(body.Category),
		Currency: domainmoney.Currency(body.Currency), TotalMinor: body.TotalMinor, Date: date,
		Notes: body.Notes, ExtrasMinor: body.ExtrasMinor,
	}
	if body.ParticipantIDs != nil {
		draft.ParticipantIDs = make([]uuid.UUID, 0, len(body.ParticipantIDs))
	}
	for _, raw := range body.ParticipantIDs {
		id, err := uuid.Parse(raw)
		if err != nil || id == uuid.Nil {
			return domainexpense.ItemizedDraftInput{}, fmt.Errorf("%w: participant IDs must be UUIDs", domainexpense.ErrDraftParticipants)
		}
		draft.ParticipantIDs = append(draft.ParticipantIDs, id)
	}
	for _, payer := range body.Payers {
		id, err := uuid.Parse(payer.PersonID)
		if err != nil || id == uuid.Nil {
			return domainexpense.ItemizedDraftInput{}, fmt.Errorf("%w: payer IDs must be UUIDs", domainexpense.ErrInvalidPayers)
		}
		draft.Payers = append(draft.Payers, domainexpense.Payer{Person: domainuser.User{ID: id}, PaidMinor: payer.PaidMinor})
	}
	for _, item := range body.Items {
		id, err := optionalDraftID(item.ID)
		if err != nil {
			return domainexpense.ItemizedDraftInput{}, fmt.Errorf("%w: item IDs must be UUIDs", domainexpense.ErrInvalidItem)
		}
		draft.Items = append(draft.Items, domainexpense.DraftItem{
			ID: id, Shared: item.Shared, ItemInput: domainexpense.ItemInput{Name: item.Name, AmountMinor: item.AmountMinor},
		})
	}
	return draft, nil
}

func optionalDraftID(raw string) (uuid.UUID, error) {
	if raw == "" {
		return uuid.Nil, nil
	}
	id, err := uuid.Parse(raw)
	if err != nil || id == uuid.Nil {
		return uuid.Nil, domainexpense.ErrInvalidPerson
	}
	return id, nil
}

func draftResult(ctx context.Context, record domainexpense.ItemizedDraftRecord, err error) (*DraftOutput, error) {
	if err != nil {
		return nil, expenseError(ctx, err)
	}
	return &DraftOutput{Body: draftResponse(record)}, nil
}

func draftResponse(record domainexpense.ItemizedDraftRecord) DraftBody {
	draft := record.Draft
	body := DraftBody{
		ID: record.ID.String(), GroupID: draft.GroupID.String(), CreatorID: record.CreatorID.String(),
		Description: draft.Description, Category: string(draft.Category), Currency: draft.Currency.String(),
		TotalMinor: draft.TotalMinor, ExtrasMinor: draft.ExtrasMinor, Date: draft.Date.Format(time.DateOnly),
		Notes: draft.Notes, Revision: draft.Revision, AllocatedItemCount: draft.AllocatedItemCount(),
		ParticipantIDs: draftIDStrings(draft.ParticipantIDs), ConfirmedPersonIDs: draftIDStrings(draft.ConfirmedPersonIDs),
		Payers: make([]DraftPayer, 0, len(draft.Payers)), Items: make([]DraftLineBody, 0, len(draft.Items)),
		EstimatedShares: []PreviewShareBody{},
	}
	if record.PostedExpenseID != uuid.Nil {
		body.PostedExpenseID = record.PostedExpenseID.String()
	}
	for _, payer := range draft.Payers {
		body.Payers = append(body.Payers, DraftPayer{PersonID: payer.Person.ID.String(), PaidMinor: payer.PaidMinor})
	}
	for _, item := range draft.Items {
		body.Items = append(body.Items, DraftLineBody{
			ID: item.ID.String(), Name: item.Name, AmountMinor: item.AmountMinor, Shared: item.Shared, PersonIDs: draftIDStrings(item.PersonIDs),
		})
	}
	if shares, err := draft.PreviewShares(); err == nil {
		for _, share := range shares {
			body.EstimatedShares = append(body.EstimatedShares, PreviewShareBody{PersonID: share.Person.ID.String(), OwedMinor: share.OwedMinor})
		}
	}
	return body
}

func draftIDStrings(ids []uuid.UUID) []string {
	result := make([]string, 0, len(ids))
	for _, id := range ids {
		result = append(result, id.String())
	}
	return result
}
