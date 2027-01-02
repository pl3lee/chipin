package expense

import (
	"context"
	"errors"
	"fmt"
	"io"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/google/uuid"
	domainactivity "github.com/pl3lee/chipin/api/internal/domain/activity"
	domainanalytics "github.com/pl3lee/chipin/api/internal/domain/analytics"
	domainblock "github.com/pl3lee/chipin/api/internal/domain/block"
	domainexpense "github.com/pl3lee/chipin/api/internal/domain/expense"
	"github.com/pl3lee/chipin/api/internal/domain/moderation"
	"github.com/pl3lee/chipin/api/internal/domain/money"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	"github.com/pl3lee/chipin/api/internal/gateway/receiptstore"
	"github.com/pl3lee/chipin/api/internal/service/rates"
)

const (
	defaultListLimit = 50
	maxListLimit     = 200
)

type ExpenseServiceImpl struct {
	repository   ExpenseRepository
	receipts     ReceiptStore
	fxGateway    FXGateway
	analytics    domainanalytics.Recorder
	blockChecker BlockChecker
}

func NewExpenseService(repository ExpenseRepository, receipts ReceiptStore, fxGateway FXGateway, analytics domainanalytics.Recorder, blockChecker BlockChecker) *ExpenseServiceImpl {
	return &ExpenseServiceImpl{repository: repository, receipts: receipts, fxGateway: fxGateway, analytics: analytics, blockChecker: blockChecker}
}

type CreateExpenseInput struct {
	Actor    domainuser.User
	ViaAgent bool
	Expense  domainexpense.Input
}

type UpdateExpenseInput struct {
	Actor             domainuser.User
	ViaAgent          bool
	ExpenseID         uuid.UUID
	Expense           domainexpense.Input
	ExpectedUpdatedAt *time.Time
}

type GetExpenseInput struct {
	Actor     domainuser.User
	ExpenseID uuid.UUID
}

type ListExpensesInput struct {
	Actor domainuser.User
	Query domainexpense.ListQuery
}

type DeleteExpenseInput struct {
	Actor     domainuser.User
	ViaAgent  bool
	ExpenseID uuid.UUID
}

type RestoreExpenseInput struct {
	Actor     domainuser.User
	ViaAgent  bool
	ExpenseID uuid.UUID
}

type PreviewExpenseInput struct {
	Actor     domainuser.User
	ExpenseID uuid.UUID
	Expense   domainexpense.Input
}

type PreviewExpenseOutput struct {
	Expense domainexpense.Expense
}

type CreatePaymentInput struct {
	Actor    domainuser.User
	ViaAgent bool
	Payment  domainexpense.PaymentInput
}

type UpdatePaymentInput struct {
	Actor     domainuser.User
	ViaAgent  bool
	ExpenseID uuid.UUID
	Payment   domainexpense.PaymentInput
}

type ListCommentsInput struct {
	Actor     domainuser.User
	ExpenseID uuid.UUID
}

type AddCommentInput struct {
	Actor     domainuser.User
	ViaAgent  bool
	ExpenseID uuid.UUID
	Body      string
}

type DeleteCommentInput struct {
	Actor     domainuser.User
	ExpenseID uuid.UUID
	CommentID uuid.UUID
}

type SetReceiptInput struct {
	Actor     domainuser.User
	ExpenseID uuid.UUID
	Data      []byte
}

type OpenReceiptInput struct {
	Actor     domainuser.User
	ExpenseID uuid.UUID
}

type ReceiptFile struct {
	ContentType string
	Reader      io.ReadCloser
}

type DeleteReceiptInput struct {
	Actor     domainuser.User
	ExpenseID uuid.UUID
}

// ClaimItemInput adds one person to a line of an itemized expense, or removes
// them. An empty PersonID means the actor.
type ClaimItemInput struct {
	Actor     domainuser.User
	ViaAgent  bool
	ExpenseID uuid.UUID
	ItemID    uuid.UUID
	PersonID  uuid.UUID
	Claim     bool
	Everyone  bool
}

type preparedExpense struct {
	expense  domainexpense.Expense
	involved []uuid.UUID
	members  []uuid.UUID
}

func (s *ExpenseServiceImpl) CreateExpense(ctx context.Context, input CreateExpenseInput) (domainexpense.Expense, error) {
	now := time.Now().UTC().Truncate(time.Microsecond)
	prepared, err := s.prepare(ctx, input.Actor, input.Expense, now, nil)
	if err != nil {
		return domainexpense.Expense{}, err
	}
	if err := s.checkDirectExpenseBlocks(ctx, prepared.expense, nil); err != nil {
		return domainexpense.Expense{}, err
	}
	prepared.expense.ModerateText(ctx, nil)
	record, err := newActivity(input.Actor, input.ViaAgent, domainactivity.KindExpenseCreated, prepared.expense, activityRecipients(prepared.involved, prepared.members), nil, "", now)
	if err != nil {
		return domainexpense.Expense{}, err
	}
	schedule, scheduleErr := newScheduleInput(input.Actor.ID, prepared.expense, prepared.expense.Repeat, now)
	if scheduleErr != nil {
		return domainexpense.Expense{}, scheduleErr
	}
	created, err := s.repository.CreateExpense(ctx, prepared.expense, schedule, record)
	if err != nil {
		return domainexpense.Expense{}, fmt.Errorf("create expense: %w", err)
	}

	converted := s.withConverted(ctx, rates.NewCache(s.fxGateway), input.Actor, created)
	s.analytics.ExpenseAdded(ctx, input.Actor.ID.String(), domainanalytics.ExpenseAddedProperties{
		InGroup:     created.GroupID != uuid.Nil,
		SplitMethod: string(created.SplitMethod),
	})

	return converted, nil
}

func (s *ExpenseServiceImpl) UpdateExpense(ctx context.Context, input UpdateExpenseInput) (domainexpense.Expense, error) {
	now := time.Now().UTC().Truncate(time.Microsecond)
	existing, err := s.loadEditableExpense(ctx, input.Actor.ID, input.ExpenseID)
	if err != nil {
		return domainexpense.Expense{}, err
	}
	if input.ExpectedUpdatedAt != nil && !existing.UpdatedAt.Equal(*input.ExpectedUpdatedAt) {
		return domainexpense.Expense{}, domainexpense.ErrExpenseChanged
	}
	prepared, err := s.prepare(ctx, input.Actor, input.Expense, now, &existing)
	if err != nil {
		return domainexpense.Expense{}, err
	}
	if err := s.checkDirectExpenseBlocks(ctx, prepared.expense, &existing); err != nil {
		return domainexpense.Expense{}, err
	}
	prepared.expense.ModerateText(ctx, &existing)
	prepareReplaceFields(&prepared.expense, existing, now)
	recipients, recipientErr := s.recipientsForUpdate(ctx, existing, prepared)
	if recipientErr != nil {
		return domainexpense.Expense{}, recipientErr
	}
	record, err := newActivity(input.Actor, input.ViaAgent, domainactivity.KindExpenseUpdated, prepared.expense, recipients, domainexpense.ChangedFields(existing, prepared.expense), "", now)
	if err != nil {
		return domainexpense.Expense{}, err
	}
	updated, err := s.repository.UpdateExpense(ctx, prepared.expense, input.ExpectedUpdatedAt, record)
	if err != nil {
		return domainexpense.Expense{}, fmt.Errorf("update expense: %w", err)
	}

	converted := s.withConverted(ctx, rates.NewCache(s.fxGateway), input.Actor, updated)
	inGroup := updated.GroupID != uuid.Nil
	domainanalytics.RecordWithProperties(ctx, s.analytics, input.Actor.ID.String(), domainanalytics.EventExpenseEdited, "", domainanalytics.EventProperties{InGroup: &inGroup, SplitMethod: string(updated.SplitMethod)})

	return converted, nil
}

// GetExpense reads one expense, including a soft-deleted one so the detail
// sheet can offer Restore.
func (s *ExpenseServiceImpl) GetExpense(ctx context.Context, input GetExpenseInput) (domainexpense.Expense, error) {
	return s.withLoadedConverted(ctx, rates.NewCache(s.fxGateway), input.Actor, input.ExpenseID)
}

func (s *ExpenseServiceImpl) ListExpenses(ctx context.Context, input ListExpensesInput) (domainexpense.Page, error) {
	query := input.Query
	query.ActorUserID = input.Actor.ID
	if query.Limit <= 0 {
		query.Limit = defaultListLimit
	}
	if query.Limit > maxListLimit {
		query.Limit = maxListLimit
	}

	page, err := s.repository.ListExpenses(ctx, query)
	if err != nil {
		return domainexpense.Page{}, fmt.Errorf("list expenses: %w", err)
	}
	cache := rates.NewCache(s.fxGateway)
	for index := range page.Expenses {
		page.Expenses[index] = s.withConverted(ctx, cache, input.Actor, page.Expenses[index])
	}

	return page, nil
}

func (s *ExpenseServiceImpl) DeleteExpense(ctx context.Context, input DeleteExpenseInput) (domainexpense.Expense, error) {
	now := time.Now().UTC().Truncate(time.Microsecond)
	existing, err := s.loadMutable(ctx, input.Actor.ID, input.ExpenseID)
	if err != nil {
		return domainexpense.Expense{}, err
	}
	if existing.IsConversion() {
		return domainexpense.Expense{}, domainexpense.ErrConversionLeg
	}
	members, err := s.groupMembers(ctx, existing.GroupID)
	if err != nil {
		return domainexpense.Expense{}, err
	}
	record, err := newActivity(input.Actor, input.ViaAgent, domainactivity.KindExpenseDeleted, existing, activityRecipients(existing.InvolvedPersonIDs(), members), nil, "", now)
	if err != nil {
		return domainexpense.Expense{}, err
	}
	deleted, err := s.repository.SetExpenseDeleted(ctx, domainexpense.Deletion{
		ActorUserID: input.Actor.ID,
		ExpenseID:   existing.ID,
		Deleted:     true,
		DeletedAt:   now,
		UpdatedAt:   now,
	}, record)
	if err != nil {
		return domainexpense.Expense{}, fmt.Errorf("delete expense: %w", err)
	}

	converted := s.withConverted(ctx, rates.NewCache(s.fxGateway), input.Actor, deleted)
	inGroup := deleted.GroupID != uuid.Nil
	domainanalytics.RecordWithProperties(ctx, s.analytics, input.Actor.ID.String(), domainanalytics.EventExpenseDeleted, "", domainanalytics.EventProperties{InGroup: &inGroup, SplitMethod: string(deleted.SplitMethod)})

	return converted, nil
}

func (s *ExpenseServiceImpl) RestoreExpense(ctx context.Context, input RestoreExpenseInput) (domainexpense.Expense, error) {
	now := time.Now().UTC().Truncate(time.Microsecond)
	existing, err := s.load(ctx, input.Actor.ID, input.ExpenseID, true)
	if err != nil {
		return domainexpense.Expense{}, err
	}
	if existing.IsConversion() {
		return domainexpense.Expense{}, domainexpense.ErrConversionLeg
	}
	if !existing.Deleted() {
		return existing, nil
	}
	members, err := s.groupMembers(ctx, existing.GroupID)
	if err != nil {
		return domainexpense.Expense{}, err
	}
	if existing.GroupID != uuid.Nil {
		if err := checkGroupMembers(members, existing.InvolvedPeople()); err != nil {
			return domainexpense.Expense{}, err
		}
	}
	record, err := newActivity(input.Actor, input.ViaAgent, domainactivity.KindExpenseRestored, existing, activityRecipients(existing.InvolvedPersonIDs(), members), nil, "", now)
	if err != nil {
		return domainexpense.Expense{}, err
	}
	restored, err := s.repository.SetExpenseDeleted(ctx, domainexpense.Deletion{
		ActorUserID: input.Actor.ID,
		ExpenseID:   existing.ID,
		Deleted:     false,
		UpdatedAt:   now,
	}, record)
	if err != nil {
		return domainexpense.Expense{}, fmt.Errorf("restore expense: %w", err)
	}

	return s.withConverted(ctx, rates.NewCache(s.fxGateway), input.Actor, restored), nil
}

func (s *ExpenseServiceImpl) PreviewExpense(ctx context.Context, input PreviewExpenseInput) (PreviewExpenseOutput, error) {
	var existing *domainexpense.Expense
	if input.ExpenseID != uuid.Nil {
		loaded, err := s.loadEditableExpense(ctx, input.Actor.ID, input.ExpenseID)
		if err != nil {
			return PreviewExpenseOutput{}, err
		}
		existing = &loaded
	}
	now := time.Now().UTC().Truncate(time.Microsecond)
	prepared, err := s.prepare(ctx, input.Actor, input.Expense, now, existing)
	if err != nil {
		return PreviewExpenseOutput{}, err
	}
	if existing != nil {
		prepareReplaceFields(&prepared.expense, *existing, now)
	}

	return PreviewExpenseOutput{Expense: prepared.expense}, nil
}

func (s *ExpenseServiceImpl) CreatePayment(ctx context.Context, input CreatePaymentInput) (domainexpense.Expense, error) {
	now := time.Now().UTC().Truncate(time.Microsecond)
	paymentInput, err := input.Payment.PaymentValidated()
	if err != nil {
		return domainexpense.Expense{}, err
	}
	prepared, err := s.prepare(ctx, input.Actor, paymentInput, now, nil)
	if err != nil {
		return domainexpense.Expense{}, err
	}
	prepared.expense.ModerateText(ctx, nil)
	record, err := newActivity(input.Actor, input.ViaAgent, domainactivity.KindPaymentRecorded, prepared.expense, activityRecipients(prepared.involved, prepared.members), nil, "", now)
	if err != nil {
		return domainexpense.Expense{}, err
	}
	created, err := s.repository.CreateExpense(ctx, prepared.expense, nil, record)
	if err != nil {
		return domainexpense.Expense{}, fmt.Errorf("create payment: %w", err)
	}

	converted := s.withConverted(ctx, rates.NewCache(s.fxGateway), input.Actor, created)
	s.analytics.SettleUpRecorded(ctx, input.Actor.ID.String())

	return converted, nil
}

func (s *ExpenseServiceImpl) UpdatePayment(ctx context.Context, input UpdatePaymentInput) (domainexpense.Expense, error) {
	now := time.Now().UTC().Truncate(time.Microsecond)
	existing, err := s.loadMutable(ctx, input.Actor.ID, input.ExpenseID)
	if err != nil {
		return domainexpense.Expense{}, err
	}
	if !existing.IsPayment() {
		return domainexpense.Expense{}, domainexpense.ErrNotPayment
	}
	paymentInput, err := input.Payment.PaymentValidated()
	if err != nil {
		return domainexpense.Expense{}, err
	}
	prepared, err := s.prepare(ctx, input.Actor, paymentInput, now, &existing)
	if err != nil {
		return domainexpense.Expense{}, err
	}
	prepared.expense.ModerateText(ctx, &existing)
	prepareReplaceFields(&prepared.expense, existing, now)
	recipients, recipientErr := s.recipientsForUpdate(ctx, existing, prepared)
	if recipientErr != nil {
		return domainexpense.Expense{}, recipientErr
	}
	record, err := newActivity(input.Actor, input.ViaAgent, domainactivity.KindPaymentUpdated, prepared.expense, recipients, nil, "", now)
	if err != nil {
		return domainexpense.Expense{}, err
	}
	updated, err := s.repository.UpdateExpense(ctx, prepared.expense, nil, record)
	if err != nil {
		return domainexpense.Expense{}, fmt.Errorf("update payment: %w", err)
	}

	return s.withConverted(ctx, rates.NewCache(s.fxGateway), input.Actor, updated), nil
}

func (s *ExpenseServiceImpl) ListComments(ctx context.Context, input ListCommentsInput) ([]domainexpense.Comment, error) {
	if _, err := s.load(ctx, input.Actor.ID, input.ExpenseID, true); err != nil {
		return nil, err
	}
	comments, err := s.repository.ListComments(ctx, input.Actor.ID, input.ExpenseID)
	if err != nil {
		return nil, fmt.Errorf("list comments: %w", err)
	}

	return comments, nil
}

func (s *ExpenseServiceImpl) AddComment(ctx context.Context, input AddCommentInput) (domainexpense.Comment, error) {
	now := time.Now().UTC().Truncate(time.Microsecond)
	body := strings.TrimSpace(input.Body)
	if body == "" || utf8.RuneCountInString(body) > domainexpense.MaxCommentLength {
		return domainexpense.Comment{}, fmt.Errorf("%w must be between 1 and %d characters", domainexpense.ErrInvalidComment, domainexpense.MaxCommentLength)
	}
	expense, err := s.loadMutable(ctx, input.Actor.ID, input.ExpenseID)
	if err != nil {
		return domainexpense.Comment{}, err
	}
	members, err := s.groupMembers(ctx, expense.GroupID)
	if err != nil {
		return domainexpense.Comment{}, err
	}
	commentID, err := uuid.NewV7()
	if err != nil {
		return domainexpense.Comment{}, fmt.Errorf("new comment id: %w", err)
	}
	body = moderation.Mask(ctx, moderation.Comment, body)
	record, err := newCommentActivity(input.Actor, input.ViaAgent, expense, activityRecipients(expense.InvolvedPersonIDs(), members), commentID, body, now)
	if err != nil {
		return domainexpense.Comment{}, err
	}
	created, err := s.repository.CreateComment(ctx, domainexpense.NewComment{
		ID:        commentID,
		ExpenseID: expense.ID,
		AuthorID:  input.Actor.ID,
		Body:      body,
		CreatedAt: now,
	}, record)
	if err != nil {
		return domainexpense.Comment{}, fmt.Errorf("add comment: %w", err)
	}

	return created, nil
}

func (s *ExpenseServiceImpl) DeleteComment(ctx context.Context, input DeleteCommentInput) error {
	if _, err := s.loadMutable(ctx, input.Actor.ID, input.ExpenseID); err != nil {
		return err
	}
	comment, err := s.repository.GetComment(ctx, input.ExpenseID, input.CommentID)
	if err != nil {
		return err
	}
	if comment.Author.ID != input.Actor.ID {
		return domainexpense.ErrCommentNotAuthor
	}
	if err := s.repository.DeleteComment(ctx, domainexpense.CommentDeletion{
		ActorUserID: input.Actor.ID,
		ExpenseID:   input.ExpenseID,
		CommentID:   input.CommentID,
		DeletedAt:   time.Now().UTC().Truncate(time.Microsecond),
	}); err != nil {
		return fmt.Errorf("delete comment: %w", err)
	}

	return nil
}

func (s *ExpenseServiceImpl) SetReceipt(ctx context.Context, input SetReceiptInput) (domainexpense.Expense, error) {
	existing, err := s.loadMutable(ctx, input.Actor.ID, input.ExpenseID)
	if err != nil {
		return domainexpense.Expense{}, err
	}
	saved, err := s.receipts.Save(ctx, receiptstore.SaveInput{
		ExpenseID: existing.ID,
		Data:      input.Data,
	})
	if err != nil {
		return domainexpense.Expense{}, receiptError(err)
	}
	updated, updateErr := s.repository.SetExpenseReceipt(ctx, domainexpense.ReceiptUpdate{
		ActorUserID: input.Actor.ID,
		ExpenseID:   existing.ID,
		Path:        saved.Path,
		ContentType: saved.ContentType,
	})
	if updateErr != nil {
		_ = s.receipts.Delete(ctx, saved.Path)
		return domainexpense.Expense{}, fmt.Errorf("set expense receipt: %w", updateErr)
	}
	if existing.ReceiptPath != "" {
		_ = s.receipts.Delete(ctx, existing.ReceiptPath)
	}

	converted := s.withConverted(ctx, rates.NewCache(s.fxGateway), input.Actor, updated)
	domainanalytics.Record(ctx, s.analytics, input.Actor.ID.String(), domainanalytics.EventReceiptUploaded, "")

	return converted, nil
}

func (s *ExpenseServiceImpl) OpenReceipt(ctx context.Context, input OpenReceiptInput) (ReceiptFile, error) {
	existing, err := s.load(ctx, input.Actor.ID, input.ExpenseID, true)
	if err != nil {
		return ReceiptFile{}, err
	}
	if !existing.HasReceipt() {
		return ReceiptFile{}, domainexpense.ErrReceiptNotFound
	}
	reader, err := s.receipts.Open(ctx, existing.ReceiptPath)
	if err != nil {
		return ReceiptFile{}, receiptError(err)
	}

	return ReceiptFile{ContentType: existing.ReceiptContentType, Reader: reader}, nil
}

func (s *ExpenseServiceImpl) DeleteReceipt(ctx context.Context, input DeleteReceiptInput) (domainexpense.Expense, error) {
	existing, err := s.loadMutable(ctx, input.Actor.ID, input.ExpenseID)
	if err != nil {
		return domainexpense.Expense{}, err
	}
	if !existing.HasReceipt() {
		return existing, nil
	}
	updated, err := s.repository.SetExpenseReceipt(ctx, domainexpense.ReceiptUpdate{
		ActorUserID: input.Actor.ID,
		ExpenseID:   existing.ID,
	})
	if err != nil {
		return domainexpense.Expense{}, fmt.Errorf("delete expense receipt: %w", err)
	}
	if err := s.receipts.Delete(ctx, existing.ReceiptPath); err != nil {
		return domainexpense.Expense{}, receiptError(err)
	}

	return s.withConverted(ctx, rates.NewCache(s.fxGateway), input.Actor, updated), nil
}

// SetItemClaim claims or unclaims one line for one person. A claim the person
// already has, or an unclaim of one they do not, changes nothing and records
// nothing.
func (s *ExpenseServiceImpl) SetItemClaim(ctx context.Context, input ClaimItemInput) (domainexpense.Expense, error) {
	now := time.Now().UTC().Truncate(time.Microsecond)
	subjectID := input.PersonID
	if subjectID == uuid.Nil {
		subjectID = input.Actor.ID
	}
	existing, err := s.load(ctx, input.Actor.ID, input.ExpenseID, true)
	if err != nil {
		return domainexpense.Expense{}, err
	}
	if existing.IsPayment() || existing.IsConversion() {
		return domainexpense.Expense{}, domainexpense.ErrExpenseNotFound
	}
	if !existing.AllowsItemClaims() {
		return domainexpense.Expense{}, domainexpense.ErrClaimNotItemized
	}
	item, ok := existing.Item(input.ItemID)
	if !ok {
		return domainexpense.Expense{}, domainexpense.ErrExpenseItemNotFound
	}
	if input.Everyone {
		return s.claimItemForEveryone(ctx, input, existing, item, now)
	}
	people, err := s.peopleByID(ctx, []uuid.UUID{subjectID})
	if err != nil {
		return domainexpense.Expense{}, err
	}
	subject, ok := people[subjectID]
	if !ok {
		return domainexpense.Expense{}, fmt.Errorf("%w: %s", domainexpense.ErrPersonNotFound, subjectID)
	}
	if subject.IsDeleted() {
		return domainexpense.Expense{}, domainexpense.ErrClaimDeletedPerson
	}
	members, err := s.groupMembers(ctx, existing.GroupID)
	if err != nil {
		return domainexpense.Expense{}, err
	}
	if !slices.Contains(members, subjectID) {
		return domainexpense.Expense{}, &domainexpense.PersonNotInGroupError{PersonName: subject.Name}
	}
	record, err := itemClaimActivity(input, existing, item, subjectID, now)
	if err != nil {
		return domainexpense.Expense{}, err
	}
	claimed, err := s.repository.SetItemClaim(ctx, domainexpense.ItemClaim{
		ActorUserID: input.Actor.ID,
		ExpenseID:   existing.ID,
		ItemID:      item.ID,
		PersonID:    subjectID,
		Claim:       input.Claim,
		UpdatedAt:   now,
	}, record)
	if err != nil {
		if errors.Is(err, domainexpense.ErrUnclaimedRepeat) {
			return domainexpense.Expense{}, domainexpense.ErrUnclaimedRepeat
		}
		return domainexpense.Expense{}, fmt.Errorf("set item claim: %w", err)
	}

	return s.withConverted(ctx, rates.NewCache(s.fxGateway), input.Actor, claimed), nil
}

func (s *ExpenseServiceImpl) claimItemForEveryone(ctx context.Context, input ClaimItemInput, expense domainexpense.Expense, item domainexpense.Item, now time.Time) (domainexpense.Expense, error) {
	members, err := s.groupMembers(ctx, expense.GroupID)
	if err != nil {
		return domainexpense.Expense{}, err
	}
	people, err := s.peopleByID(ctx, members)
	if err != nil {
		return domainexpense.Expense{}, err
	}
	records := make(map[uuid.UUID]domainactivity.NewActivity, len(people))
	for _, personID := range members {
		person, ok := people[personID]
		if !ok || person.IsDeleted() {
			continue
		}
		record, err := itemClaimActivity(input, expense, item, personID, now)
		if err != nil {
			return domainexpense.Expense{}, err
		}
		records[personID] = record
	}
	claimed, err := s.repository.SetItemClaims(ctx, domainexpense.ItemClaim{
		ActorUserID: input.Actor.ID, ExpenseID: expense.ID, GroupID: expense.GroupID,
		ItemID: item.ID, Claim: true, Everyone: true, UpdatedAt: now,
	}, records)
	if err != nil {
		return domainexpense.Expense{}, err
	}
	return s.withConverted(ctx, rates.NewCache(s.fxGateway), input.Actor, claimed), nil
}

func itemClaimActivity(input ClaimItemInput, expense domainexpense.Expense, item domainexpense.Item, subjectID uuid.UUID, now time.Time) (domainactivity.NewActivity, error) {
	kind := domainactivity.KindItemClaimed
	if !input.Claim {
		kind = domainactivity.KindItemUnclaimed
	}
	payers := make([]uuid.UUID, 0, len(expense.Payers))
	for _, payer := range expense.Payers {
		payers = append(payers, payer.Person.ID)
	}
	record, err := newActivity(input.Actor, input.ViaAgent, kind, expense, activityRecipients(payers, []uuid.UUID{subjectID}), nil, "", now)
	if err != nil {
		return domainactivity.NewActivity{}, err
	}
	record.Payload.ItemName = item.Name
	record.Payload.TotalMinor = &item.AmountMinor
	record.Payload.SubjectPersonID = &subjectID
	return record, nil
}

func (s *ExpenseServiceImpl) ConfirmItemClaims(ctx context.Context, input GetExpenseInput) error {
	return s.repository.ConfirmItemClaims(ctx, domainexpense.GetInput{ActorUserID: input.Actor.ID, ExpenseID: input.ExpenseID})
}

func checkGroupMembers(members []uuid.UUID, people []domainuser.User) error {
	if person, found := domainexpense.FirstNonMember(members, people); found {
		return &domainexpense.PersonNotInGroupError{PersonName: person.Name}
	}

	return nil
}

func (s *ExpenseServiceImpl) prepare(ctx context.Context, actor domainuser.User, input domainexpense.Input, now time.Time, existing *domainexpense.Expense) (preparedExpense, error) {
	validated, err := input.Validated()
	if err != nil {
		return preparedExpense{}, err
	}
	shares, err := validated.ComputedShares()
	if err != nil {
		return preparedExpense{}, err
	}
	peopleIDs := involvedPersonIDs(validated)
	people, err := s.peopleByID(ctx, peopleIDs)
	if err != nil {
		return preparedExpense{}, err
	}
	// A person who deleted their account can stay on the expense they are
	// already on: the survivors still fix its description, date or amount. Only
	// adding one is refused.
	kept := existingPersonIDs(existing)
	involved := make([]uuid.UUID, 0, len(peopleIDs))
	for _, personID := range peopleIDs {
		if _, ok := people[personID]; !ok {
			return preparedExpense{}, fmt.Errorf("%w: %s", domainexpense.ErrPersonNotFound, personID)
		}
		// A payment is how an existing balance with a deleted person is
		// settled, so only expenses refuse them.
		if validated.Kind == domainexpense.KindExpense && people[personID].IsDeleted() &&
			!slices.Contains(kept, personID) {
			return preparedExpense{}, fmt.Errorf("prepare expense: %w", domainuser.ErrPersonDeleted)
		}
		involved = append(involved, personID)
	}
	var members []uuid.UUID
	if validated.GroupID != uuid.Nil {
		members, err = s.repository.ListGroupMemberIDs(ctx, validated.GroupID)
		if err != nil {
			return preparedExpense{}, fmt.Errorf("list group members: %w", err)
		}
		if !slices.Contains(members, actor.ID) {
			return preparedExpense{}, domainexpense.ErrGroupNotFound
		}
		involvedPeople := make([]domainuser.User, 0, len(involved))
		for _, personID := range involved {
			involvedPeople = append(involvedPeople, people[personID])
		}
		if err := checkGroupMembers(members, involvedPeople); err != nil {
			return preparedExpense{}, err
		}
	} else if !slices.Contains(involved, actor.ID) {
		return preparedExpense{}, domainexpense.ErrNotInvolved
	}

	expenseID, err := uuid.NewV7()
	if err != nil {
		return preparedExpense{}, fmt.Errorf("new expense id: %w", err)
	}
	built := domainexpense.Expense{
		ID:          expenseID,
		Kind:        validated.Kind,
		GroupID:     validated.GroupID,
		Description: validated.Description,
		Category:    validated.Category,
		Currency:    validated.Currency,
		TotalMinor:  validated.TotalMinor,
		SplitMethod: validated.Split.Method,
		ExtrasMinor: validated.Split.ExtrasMinor,
		Date:        dateOnly(validated.Date),
		Notes:       validated.Notes,
		Repeat:      validated.Repeat,
		Payers:      validated.Payers,
		Shares:      shares,
		CreatedBy:   domainuser.User{ID: actor.ID},
		UpdatedBy:   domainuser.User{ID: actor.ID},
		CreatedAt:   now,
		UpdatedAt:   now,
	}
	if built.AllowsItemClaims() && !built.Repeat.Active() {
		switch {
		case validated.LetPeopleClaimItems != nil:
			built.LetPeopleClaimItems = *validated.LetPeopleClaimItems
		case existing != nil:
			built.LetPeopleClaimItems = existing.LetPeopleClaimItems
		default:
			built.LetPeopleClaimItems = slices.ContainsFunc(validated.Split.Items, func(item domainexpense.ItemInput) bool {
				return len(item.PersonIDs) == 0
			})
		}
	}
	built.Items, err = buildItems(validated.Split.Items, people, existingItemIDs(existing))
	if err != nil {
		return preparedExpense{}, err
	}

	return preparedExpense{expense: built, involved: involved, members: members}, nil
}

func prepareReplaceFields(expense *domainexpense.Expense, existing domainexpense.Expense, now time.Time) {
	expense.ID = existing.ID
	expense.CreatedBy = existing.CreatedBy
	expense.CreatedAt = existing.CreatedAt
	expense.UpdatedAt = now
	expense.ReceiptPath = existing.ReceiptPath
	expense.ReceiptContentType = existing.ReceiptContentType
	expense.RecurringScheduleID = existing.RecurringScheduleID
	expense.DeletedAt = existing.DeletedAt
}

func (s *ExpenseServiceImpl) recipientsForUpdate(ctx context.Context, existing domainexpense.Expense, prepared preparedExpense) ([]uuid.UUID, error) {
	recipients := activityRecipients(existing.InvolvedPersonIDs(), prepared.involved, prepared.members)
	if existing.GroupID != uuid.Nil && existing.GroupID != prepared.expense.GroupID {
		previousMembers, err := s.repository.ListGroupMemberIDs(ctx, existing.GroupID)
		if err != nil {
			return nil, fmt.Errorf("list group members: %w", err)
		}
		recipients = activityRecipients(recipients, previousMembers)
	}

	return recipients, nil
}

func (s *ExpenseServiceImpl) groupMembers(ctx context.Context, groupID uuid.UUID) ([]uuid.UUID, error) {
	if groupID == uuid.Nil {
		return nil, nil
	}
	members, err := s.repository.ListGroupMemberIDs(ctx, groupID)
	if err != nil {
		return nil, fmt.Errorf("list group members: %w", err)
	}

	return members, nil
}

func (s *ExpenseServiceImpl) peopleByID(ctx context.Context, ids []uuid.UUID) (map[uuid.UUID]domainuser.User, error) {
	people, err := s.repository.ListPeopleByIDs(ctx, ids)
	if err != nil {
		return nil, fmt.Errorf("list people: %w", err)
	}
	byID := make(map[uuid.UUID]domainuser.User, len(people))
	for _, person := range people {
		byID[person.ID] = person
	}

	return byID, nil
}

// loadEditableExpense reads one expense to edit it as an expense: a mutable
// expense that is neither a payment nor a conversion leg.
func (s *ExpenseServiceImpl) loadEditableExpense(ctx context.Context, actorID uuid.UUID, expenseID uuid.UUID) (domainexpense.Expense, error) {
	existing, err := s.loadMutable(ctx, actorID, expenseID)
	if err != nil {
		return domainexpense.Expense{}, err
	}
	if existing.IsConversion() {
		return domainexpense.Expense{}, domainexpense.ErrConversionLeg
	}
	if existing.IsPayment() {
		return domainexpense.Expense{}, domainexpense.ErrNotExpense
	}

	return existing, nil
}

// loadMutable reads one expense for a write and refuses a soft-deleted one;
// restore is the only mutation allowed on a deleted expense.
func (s *ExpenseServiceImpl) loadMutable(ctx context.Context, actorID uuid.UUID, expenseID uuid.UUID) (domainexpense.Expense, error) {
	existing, err := s.load(ctx, actorID, expenseID, true)
	if err != nil {
		return domainexpense.Expense{}, err
	}
	if existing.Deleted() {
		return domainexpense.Expense{}, domainexpense.ErrExpenseDeleted
	}

	return existing, nil
}

// withConverted fills in the expense's figures in the viewer's default currency
// when the expense is in another currency and rates are available. A missing or
// broken rate table leaves the figures empty instead of failing the read.
func (s *ExpenseServiceImpl) withConverted(
	ctx context.Context,
	cache *rates.Cache,
	actor domainuser.User,
	expense domainexpense.Expense,
) domainexpense.Expense {
	defaultCurrency := money.Currency(actor.NormalizedDefaultCurrency())
	if expense.Currency == defaultCurrency {
		return expense
	}
	total, err := cache.Convert(ctx, expense.TotalMinor, expense.Currency, defaultCurrency)
	if err != nil {
		return expense
	}
	myShare, err := cache.Convert(ctx, myShareMinor(expense, actor.ID), expense.Currency, defaultCurrency)
	if err != nil {
		return expense
	}
	myEffect, err := cache.Convert(ctx, expense.MyEffectMinor, expense.Currency, defaultCurrency)
	if err != nil {
		return expense
	}
	ratesDate := total.RatesDate
	if myShare.RatesDate > ratesDate {
		ratesDate = myShare.RatesDate
	}
	if myEffect.RatesDate > ratesDate {
		ratesDate = myEffect.RatesDate
	}
	expense.Converted = &domainexpense.Converted{
		Currency:      defaultCurrency,
		TotalMinor:    total.AmountMinor,
		MyShareMinor:  myShare.AmountMinor,
		MyEffectMinor: myEffect.AmountMinor,
		RatesDate:     ratesDate,
	}

	return expense
}

func (s *ExpenseServiceImpl) withLoadedConverted(
	ctx context.Context,
	cache *rates.Cache,
	actor domainuser.User,
	expenseID uuid.UUID,
) (domainexpense.Expense, error) {
	expense, err := s.load(ctx, actor.ID, expenseID, true)
	if err != nil {
		return domainexpense.Expense{}, err
	}

	return s.withConverted(ctx, cache, actor, expense), nil
}

func myShareMinor(expense domainexpense.Expense, actorID uuid.UUID) int64 {
	var owed int64
	for _, share := range expense.Shares {
		if share.Person.ID == actorID {
			owed += share.OwedMinor
		}
	}

	return owed
}

func (s *ExpenseServiceImpl) load(ctx context.Context, actorID uuid.UUID, expenseID uuid.UUID, includeDeleted bool) (domainexpense.Expense, error) {
	expense, err := s.repository.GetExpense(ctx, domainexpense.GetInput{
		ActorUserID:    actorID,
		ExpenseID:      expenseID,
		IncludeDeleted: includeDeleted,
	})
	if err != nil {
		return domainexpense.Expense{}, err
	}

	return expense, nil
}

// newScheduleInput builds the recurring schedule a template expense needs, or
// nil when the expense does not repeat.
func newScheduleInput(actorID uuid.UUID, expense domainexpense.Expense, repeat domainexpense.Repeat, now time.Time) (*domainexpense.ScheduleInput, error) {
	if !repeat.Active() {
		return nil, nil
	}
	schedule, err := domainexpense.NewTemplateSchedule(expense.ID, actorID, repeat, expense.Date, now)
	if err != nil {
		return nil, fmt.Errorf("new schedule id: %w", err)
	}

	return &schedule, nil
}

func newActivity(actor domainuser.User, viaAgent bool, kind domainactivity.Kind, expense domainexpense.Expense, recipients []uuid.UUID, changedFields []string, commentBody string, now time.Time) (domainactivity.NewActivity, error) {
	activityID, err := uuid.NewV7()
	if err != nil {
		return domainactivity.NewActivity{}, fmt.Errorf("new activity id: %w", err)
	}
	total := expense.TotalMinor
	payload := domainactivity.Payload{
		ExpenseDescription: expense.Description,
		TotalMinor:         &total,
		Currency:           expense.Currency.String(),
		ChangedFields:      changedFields,
		CommentBody:        commentBody,
	}

	return domainactivity.NewActivity{
		ID:          activityID,
		ActorUserID: actor.ID,
		ViaAgent:    viaAgent,
		Kind:        kind,
		GroupID:     expense.GroupID,
		ExpenseID:   expense.ID,
		Payload:     payload,
		Recipients:  recipients,
		CreatedAt:   now,
	}, nil
}

func newCommentActivity(actor domainuser.User, viaAgent bool, expense domainexpense.Expense, recipients []uuid.UUID, commentID uuid.UUID, body string, now time.Time) (domainactivity.NewActivity, error) {
	record, err := newActivity(actor, viaAgent, domainactivity.KindCommentAdded, expense, recipients, nil, body, now)
	if err != nil {
		return domainactivity.NewActivity{}, err
	}
	record.Payload.CommentID = &commentID

	return record, nil
}

func activityRecipients(groups ...[]uuid.UUID) []uuid.UUID {
	seen := make(map[uuid.UUID]struct{}, 8)
	recipients := make([]uuid.UUID, 0, 8)
	for _, group := range groups {
		for _, id := range group {
			if id == uuid.Nil {
				continue
			}
			if _, ok := seen[id]; ok {
				continue
			}
			seen[id] = struct{}{}
			recipients = append(recipients, id)
		}
	}

	return recipients
}

// existingPersonIDs are the people already on an expense, which an update may
// keep even after one of them deleted their account.
func existingPersonIDs(existing *domainexpense.Expense) []uuid.UUID {
	if existing == nil {
		return nil
	}
	ids := make([]uuid.UUID, 0, len(existing.Payers)+len(existing.Shares))
	for _, payer := range existing.Payers {
		ids = append(ids, payer.Person.ID)
	}
	for _, share := range existing.Shares {
		ids = append(ids, share.Person.ID)
	}

	return ids
}

func involvedPersonIDs(input domainexpense.Input) []uuid.UUID {
	ids := make([]uuid.UUID, 0, len(input.Payers)+len(input.Split.Participants))
	seen := make(map[uuid.UUID]struct{}, cap(ids))
	add := func(id uuid.UUID) {
		if id == uuid.Nil {
			return
		}
		if _, ok := seen[id]; ok {
			return
		}
		seen[id] = struct{}{}
		ids = append(ids, id)
	}
	for _, payer := range input.Payers {
		add(payer.Person.ID)
	}
	for _, participant := range input.Split.Participants {
		add(participant.PersonID)
	}
	for _, item := range input.Split.Items {
		for _, personID := range item.PersonIDs {
			add(personID)
		}
	}

	return ids
}

// existingItemIDs are the line ids an update may keep, or nil for a create,
// which ignores the ids a client sends.
func existingItemIDs(existing *domainexpense.Expense) map[uuid.UUID]struct{} {
	if existing == nil {
		return nil
	}
	ids := make(map[uuid.UUID]struct{}, len(existing.Items))
	for _, item := range existing.Items {
		ids[item.ID] = struct{}{}
	}

	return ids
}

func buildItems(items []domainexpense.ItemInput, people map[uuid.UUID]domainuser.User, kept map[uuid.UUID]struct{}) ([]domainexpense.Item, error) {
	built := make([]domainexpense.Item, 0, len(items))
	used := make(map[uuid.UUID]struct{}, len(items))
	for _, item := range items {
		if kept != nil && item.ID != uuid.Nil {
			if _, ok := kept[item.ID]; !ok {
				return nil, fmt.Errorf("%w %s is not on this expense", domainexpense.ErrInvalidItem, item.ID)
			}
			if _, ok := used[item.ID]; ok {
				return nil, fmt.Errorf("%w %s appears twice", domainexpense.ErrInvalidItem, item.ID)
			}
			used[item.ID] = struct{}{}
		}
		itemID := item.ID
		if kept == nil || itemID == uuid.Nil {
			generated, err := uuid.NewV7()
			if err != nil {
				return nil, fmt.Errorf("new item id: %w", err)
			}
			itemID = generated
		}
		assignees := make([]domainuser.User, 0, len(item.PersonIDs))
		for _, personID := range item.PersonIDs {
			person, ok := people[personID]
			if !ok {
				return nil, fmt.Errorf("%w: %s", domainexpense.ErrPersonNotFound, personID)
			}
			assignees = append(assignees, person)
		}
		built = append(built, domainexpense.Item{
			ID:          itemID,
			Name:        item.Name,
			AmountMinor: item.AmountMinor,
			People:      assignees,
		})
	}

	return built, nil
}

func dateOnly(value time.Time) time.Time {
	return time.Date(value.Year(), value.Month(), value.Day(), 0, 0, 0, 0, time.UTC)
}

func receiptError(err error) error {
	switch {
	case errors.Is(err, receiptstore.ErrUnsupportedContentType):
		return domainexpense.ErrReceiptUnsupported
	case errors.Is(err, receiptstore.ErrTooLarge):
		return domainexpense.ErrReceiptTooLarge
	case errors.Is(err, receiptstore.ErrEmpty):
		return domainexpense.ErrReceiptEmpty
	case errors.Is(err, receiptstore.ErrNotFound):
		return domainexpense.ErrReceiptNotFound
	default:
		return err
	}
}

func (s *ExpenseServiceImpl) checkDirectExpenseBlocks(ctx context.Context, next domainexpense.Expense, existing *domainexpense.Expense) error {
	if next.GroupID != uuid.Nil || next.Kind != domainexpense.KindExpense {
		return nil
	}
	people := next.InvolvedPeople()
	ids := make([]uuid.UUID, 0, len(people))
	for _, person := range people {
		ids = append(ids, person.ID)
	}
	old := map[uuid.UUID]struct{}{}
	if existing != nil {
		for _, p := range existing.InvolvedPeople() {
			old[p.ID] = struct{}{}
		}
	}
	pairs, err := s.blockChecker.BlockedPairsAmong(ctx, ids)
	if err != nil {
		return fmt.Errorf("check direct expense blocks: %w", err)
	}
	for _, pair := range pairs {
		if _, firstWas := old[pair[0]]; firstWas {
			if _, secondWas := old[pair[1]]; secondWas {
				continue
			}
		}
		return domainblock.ErrPersonBlocked
	}
	return nil
}
