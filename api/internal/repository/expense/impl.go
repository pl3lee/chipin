package expense

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	domainactivity "github.com/pl3lee/chipin/api/internal/domain/activity"
	domaincategory "github.com/pl3lee/chipin/api/internal/domain/category"
	domainexpense "github.com/pl3lee/chipin/api/internal/domain/expense"
	domainmoney "github.com/pl3lee/chipin/api/internal/domain/money"
	domainsplit "github.com/pl3lee/chipin/api/internal/domain/split"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	activityrepo "github.com/pl3lee/chipin/api/internal/repository/activity"
	repositorydb "github.com/pl3lee/chipin/api/internal/repository/db"
	sqlc "github.com/pl3lee/chipin/api/internal/repository/db/sqlc"
)

type ExpenseRepositoryImpl struct {
	queries       *sqlc.Queries
	transactor    repositorydb.Transactor
	activities    *activityrepo.ActivityRepositoryImpl
	personCreator PersonCreator
	memberAdder   MemberAdder
}

func NewExpenseRepository(queries *sqlc.Queries, transactor repositorydb.Transactor, activities *activityrepo.ActivityRepositoryImpl, personCreator PersonCreator, memberAdder MemberAdder) *ExpenseRepositoryImpl {
	return &ExpenseRepositoryImpl{queries: queries, transactor: transactor, activities: activities, personCreator: personCreator, memberAdder: memberAdder}
}

// CreateExpense stores the expense, its payers, shares and items, the
// friendships it creates between the people it involves, its recurring schedule
// when it repeats, and its activity in one transaction.
func (r *ExpenseRepositoryImpl) CreateExpense(ctx context.Context, input domainexpense.Expense, schedule *domainexpense.ScheduleInput, record domainactivity.NewActivity) (domainexpense.Expense, error) {
	var created domainexpense.Expense

	txErr := r.transactor.InTx(ctx, r.queries, func(queries *sqlc.Queries) error {
		if err := insertExpense(ctx, queries, input); err != nil {
			return err
		}
		if schedule != nil {
			if err := attachSchedule(ctx, queries, input.ID, *schedule); err != nil {
				return err
			}
		}
		if err := r.record(ctx, queries, record); err != nil {
			return err
		}
		var readErr error
		created, readErr = r.getExpense(ctx, queries, domainexpense.GetInput{ActorUserID: record.ActorUserID, ExpenseID: input.ID})
		return readErr
	})
	if txErr != nil {
		return domainexpense.Expense{}, fmt.Errorf("create expense: %w", txErr)
	}

	return created, nil
}

// UpdateExpense replaces the payers, shares and items of an existing expense and
// records the update in the same transaction. The desired repeat drives the
// schedule in that transaction: none stops it, a frequency with no active
// schedule creates one, and a changed date or frequency moves it to the first
// occurrence it has not created yet.
func (r *ExpenseRepositoryImpl) UpdateExpense(ctx context.Context, input domainexpense.Expense, expectedUpdatedAt *time.Time, record domainactivity.NewActivity) (domainexpense.Expense, error) {
	var updated domainexpense.Expense

	txErr := r.transactor.InTx(ctx, r.queries, func(queries *sqlc.Queries) error {
		locked, lockErr := queries.LockExpenseRow(ctx, pgtypeUUID(input.ID))
		if errors.Is(lockErr, pgx.ErrNoRows) {
			return domainexpense.ErrExpenseNotFound
		}
		if lockErr != nil {
			return lockErr
		}
		if locked.DeletedAt.Valid {
			return domainexpense.ErrExpenseDeleted
		}
		if expectedUpdatedAt != nil && !locked.UpdatedAt.Time.Equal(*expectedUpdatedAt) {
			return domainexpense.ErrExpenseChanged
		}
		previousDate := locked.ExpenseDate
		_, err := queries.UpdateExpense(ctx, sqlc.UpdateExpenseParams{
			GroupID:             pgtypeUUID(input.GroupID),
			Description:         input.Description,
			Category:            string(input.Category),
			Currency:            input.Currency.String(),
			TotalMinor:          input.TotalMinor,
			SplitMethod:         string(input.SplitMethod),
			ExtrasMinor:         input.ExtrasMinor,
			LetPeopleClaimItems: input.LetPeopleClaimItems,
			ExpenseDate:         input.Date,
			Notes:               input.Notes,
			UpdatedByUserID:     pgtypeUUID(input.UpdatedBy.ID),
			UpdatedAt:           pgtypeTimestamptz(input.UpdatedAt),
			ID:                  pgtypeUUID(input.ID),
		})
		if errors.Is(err, pgx.ErrNoRows) {
			return domainexpense.ErrExpenseNotFound
		}
		if err != nil {
			return err
		}
		if err := replaceExpenseRows(ctx, queries, input); err != nil {
			return err
		}
		if !input.LetPeopleClaimItems || slices.ContainsFunc(record.Payload.ChangedFields, func(field string) bool {
			return field == "split" || field == "currency" || field == "payers" || field == "group"
		}) {
			if err := queries.DeleteExpenseItemClaimConfirmations(ctx, pgtypeUUID(input.ID)); err != nil {
				return err
			}
		}
		if err := syncTemplateSchedule(ctx, queries, input, previousDate); err != nil {
			return err
		}
		if err := r.record(ctx, queries, record); err != nil {
			return err
		}
		var readErr error
		updated, readErr = r.getExpense(ctx, queries, domainexpense.GetInput{
			ActorUserID: record.ActorUserID, ExpenseID: input.ID, IncludeDeleted: true,
		})
		return readErr
	})
	if txErr != nil {
		return domainexpense.Expense{}, fmt.Errorf("update expense: %w", txErr)
	}

	return updated, nil
}

func (r *ExpenseRepositoryImpl) SetExpenseDeleted(ctx context.Context, input domainexpense.Deletion, record domainactivity.NewActivity) (domainexpense.Expense, error) {
	var updated domainexpense.Expense

	txErr := r.transactor.InTx(ctx, r.queries, func(queries *sqlc.Queries) error {
		locked, lockErr := queries.LockExpenseRow(ctx, pgtypeUUID(input.ExpenseID))
		if errors.Is(lockErr, pgx.ErrNoRows) {
			return domainexpense.ErrExpenseNotFound
		}
		if lockErr != nil {
			return lockErr
		}
		if input.Deleted && locked.DeletedAt.Valid {
			return domainexpense.ErrExpenseDeleted
		}
		if !input.Deleted && !locked.DeletedAt.Valid {
			var readErr error
			updated, readErr = r.getExpense(ctx, queries, domainexpense.GetInput{
				ActorUserID: input.ActorUserID, ExpenseID: input.ExpenseID, IncludeDeleted: true,
			})
			return readErr
		}
		deletedAt := pgtypeTimestamptz(input.DeletedAt)
		if !input.Deleted {
			deletedAt = pgtype.Timestamptz{}
		}
		if _, err := queries.SetExpenseDeleted(ctx, sqlc.SetExpenseDeletedParams{
			DeletedAt:       deletedAt,
			UpdatedByUserID: pgtypeUUID(input.ActorUserID),
			UpdatedAt:       pgtypeTimestamptz(input.UpdatedAt),
			ID:              pgtypeUUID(input.ExpenseID),
		}); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return domainexpense.ErrExpenseNotFound
			}
			return err
		}
		if input.Deleted {
			if err := stopActiveSchedule(ctx, queries, input.ExpenseID, input.DeletedAt); err != nil {
				return err
			}
		} else if err := reopenScheduleStoppedAt(ctx, queries, input.ExpenseID, locked.DeletedAt.Time, input.UpdatedAt); err != nil {
			return err
		}
		if err := r.record(ctx, queries, record); err != nil {
			return err
		}
		var readErr error
		updated, readErr = r.getExpense(ctx, queries, domainexpense.GetInput{
			ActorUserID: input.ActorUserID, ExpenseID: input.ExpenseID, IncludeDeleted: true,
		})
		if readErr != nil {
			return readErr
		}
		if !input.Deleted {
			if err := ensureFriendPairs(ctx, queries, updated.InvolvedPersonIDs()); err != nil {
				return err
			}
		}

		return nil
	})
	if txErr != nil {
		return domainexpense.Expense{}, fmt.Errorf("set expense deleted: %w", txErr)
	}

	return updated, nil
}

// SetItemClaim changes one line's assignees, recomputes every share from the
// lines and records the change in one transaction that locks the expense row, so
// two claims at once never lose each other. Expense.ApplyItemClaim decides the
// change, so a claim the person already has, or an unclaim of one they do not,
// writes and records nothing.
func (r *ExpenseRepositoryImpl) ConfirmItemClaims(ctx context.Context, input domainexpense.GetInput) error {
	id := pgtypeUUID(input.ExpenseID)
	return r.transactor.InTx(ctx, r.queries, func(queries *sqlc.Queries) error {
		if _, err := queries.LockExpenseRow(ctx, id); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return domainexpense.ErrExpenseNotFound
			}
			return err
		}
		actorID := pgtypeUUID(input.ActorUserID)
		row, err := queries.GetExpenseForActor(ctx, sqlc.GetExpenseForActorParams{
			ExpenseID: id, ActorUserID: actorID, IncludeDeleted: true,
		})
		if errors.Is(err, pgx.ErrNoRows) {
			return domainexpense.ErrExpenseNotFound
		}
		if err != nil {
			return err
		}
		if row.DeletedAt.Valid {
			return domainexpense.ErrExpenseDeleted
		}
		if !row.LetPeopleClaimItems {
			return domainexpense.ErrClaimConfirmationUnavailable
		}
		return queries.ConfirmExpenseItemClaims(ctx, sqlc.ConfirmExpenseItemClaimsParams{ExpenseID: id, UserID: actorID})
	})
}

func (r *ExpenseRepositoryImpl) SetItemClaim(ctx context.Context, input domainexpense.ItemClaim, record domainactivity.NewActivity) (domainexpense.Expense, error) {
	return r.SetItemClaims(ctx, input, map[uuid.UUID]domainactivity.NewActivity{input.PersonID: record})
}

func (r *ExpenseRepositoryImpl) SetItemClaims(ctx context.Context, input domainexpense.ItemClaim, records map[uuid.UUID]domainactivity.NewActivity) (domainexpense.Expense, error) {
	var updated domainexpense.Expense

	txErr := r.transactor.InTx(ctx, r.queries, func(queries *sqlc.Queries) error {
		if input.GroupID != uuid.Nil {
			if err := checkClaimRoster(ctx, queries, input.GroupID, records); err != nil {
				return err
			}
		}
		row, err := queries.LockExpenseRow(ctx, pgtypeUUID(input.ExpenseID))
		if errors.Is(err, pgx.ErrNoRows) {
			return domainexpense.ErrExpenseNotFound
		}
		if err != nil {
			return err
		}
		repeat, repeatErr := queries.ExpenseRepeat(ctx, pgtypeUUID(input.ExpenseID))
		if repeatErr != nil {
			return repeatErr
		}
		lockedRecord := recordFromExpenseRow(row)
		if input.GroupID != uuid.Nil && uuidFromPgtype(row.GroupID) != input.GroupID {
			return domainexpense.ErrExpenseNotFound
		}
		lockedRecord.Repeat = repeat
		locked, lockErr := r.hydrate(ctx, queries, []expenseRecord{lockedRecord})
		if lockErr != nil {
			return lockErr
		}
		changedAny := false
		for personID, record := range records {
			changed, claimErr := locked[0].ApplyItemClaim(input.ItemID, personID, input.Claim)
			if claimErr != nil {
				return claimErr
			}
			if !changed {
				continue
			}
			input.PersonID = personID
			if writeErr := writeItemClaim(ctx, queries, input); writeErr != nil {
				return writeErr
			}
			if row.LetPeopleClaimItems {
				if err := writeItemClaimAnswer(ctx, queries, input, locked[0].AnswerAfterClaim(input)); err != nil {
					return err
				}
			}
			if err := r.record(ctx, queries, record); err != nil {
				return err
			}
			changedAny = true
		}
		if changedAny {
			if err := r.recalculateItemClaims(ctx, queries, input, lockedRecord); err != nil {
				return err
			}
		}
		reread, rereadErr := r.getExpense(ctx, queries, domainexpense.GetInput{
			ActorUserID:    input.ActorUserID,
			ExpenseID:      input.ExpenseID,
			IncludeDeleted: true,
		})
		if rereadErr != nil {
			return rereadErr
		}
		updated = reread
		if changedAny && !reread.Deleted() {
			if err := ensureFriendPairs(ctx, queries, reread.InvolvedPersonIDs()); err != nil {
				return err
			}
		}

		return nil
	})
	if txErr != nil {
		return domainexpense.Expense{}, fmt.Errorf("set item claim: %w", txErr)
	}

	return updated, nil
}

func checkClaimRoster(ctx context.Context, queries *sqlc.Queries, groupID uuid.UUID, records map[uuid.UUID]domainactivity.NewActivity) error {
	id := pgtypeUUID(groupID)
	if _, err := queries.LockGroup(ctx, id); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return domainexpense.ErrExpenseNotFound
		}
		return err
	}
	members, err := queries.ListExpenseGroupMemberIDs(ctx, id)
	if err != nil {
		return err
	}
	people, err := queries.ListExpensePeopleByIDs(ctx, members)
	if err != nil {
		return err
	}
	count := 0
	for _, person := range people {
		if person.DeletedAt.Valid {
			continue
		}
		if _, exists := records[uuidFromPgtype(person.ID)]; !exists {
			return domainexpense.ErrClaimRosterChanged
		}
		count++
	}
	if count != len(records) {
		return domainexpense.ErrClaimRosterChanged
	}
	return nil
}

func writeItemClaim(ctx context.Context, queries *sqlc.Queries, input domainexpense.ItemClaim) error {
	if input.Claim {
		if err := queries.CreateExpenseItemAssignee(ctx, sqlc.CreateExpenseItemAssigneeParams{
			ItemID: pgtypeUUID(input.ItemID),
			UserID: pgtypeUUID(input.PersonID),
		}); err != nil {
			return err
		}
	} else if err := queries.DeleteExpenseItemAssignee(ctx, sqlc.DeleteExpenseItemAssigneeParams{
		ItemID: pgtypeUUID(input.ItemID),
		UserID: pgtypeUUID(input.PersonID),
	}); err != nil {
		return err
	}
	return nil
}

func writeItemClaimAnswer(ctx context.Context, queries *sqlc.Queries, input domainexpense.ItemClaim, answer domainexpense.ItemClaimAnswer) error {
	expenseID, userID := pgtypeUUID(input.ExpenseID), pgtypeUUID(input.PersonID)
	switch answer {
	case domainexpense.ItemClaimAnswered:
		return queries.ConfirmExpenseItemClaims(ctx, sqlc.ConfirmExpenseItemClaimsParams{ExpenseID: expenseID, UserID: userID})
	case domainexpense.ItemClaimAnswerCleared:
		return queries.DeleteExpenseItemClaimConfirmation(ctx, sqlc.DeleteExpenseItemClaimConfirmationParams{ExpenseID: expenseID, UserID: userID})
	case domainexpense.ItemClaimAnswerKept:
	}
	return nil
}

func (r *ExpenseRepositoryImpl) recalculateItemClaims(ctx context.Context, queries *sqlc.Queries, input domainexpense.ItemClaim, lockedRecord expenseRecord) error {
	claimed, claimErr := r.hydrate(ctx, queries, []expenseRecord{lockedRecord})
	if claimErr != nil {
		return claimErr
	}
	shares, sharesErr := claimed[0].ItemizedShares()
	if sharesErr != nil {
		return sharesErr
	}
	if err := queries.TouchExpense(ctx, sqlc.TouchExpenseParams{
		UpdatedByUserID: pgtypeUUID(input.ActorUserID),
		UpdatedAt:       pgtypeTimestamptz(input.UpdatedAt),
		ID:              pgtypeUUID(input.ExpenseID),
	}); err != nil {
		return err
	}
	if err := queries.DeleteExpenseShares(ctx, pgtypeUUID(input.ExpenseID)); err != nil {
		return err
	}
	for _, share := range shares {
		if err := queries.CreateExpenseShare(ctx, sqlc.CreateExpenseShareParams{
			ExpenseID:  pgtypeUUID(input.ExpenseID),
			UserID:     pgtypeUUID(share.Person.ID),
			OwedMinor:  share.OwedMinor,
			InputValue: share.Value,
		}); err != nil {
			return err
		}
	}

	return nil
}

// SetExpenseReceipt writes the receipt columns and answers the expense the way
// an edit of it reads, the two in one transaction: a receipt the actor cannot
// read back leaves the stored reference as it was.
func (r *ExpenseRepositoryImpl) SetExpenseReceipt(ctx context.Context, input domainexpense.ReceiptUpdate) (domainexpense.Expense, error) {
	var updated domainexpense.Expense

	txErr := r.transactor.InTx(ctx, r.queries, func(queries *sqlc.Queries) error {
		_, err := queries.SetExpenseReceipt(ctx, sqlc.SetExpenseReceiptParams{
			ReceiptPath:        pgtypeText(input.Path),
			ReceiptContentType: pgtypeText(input.ContentType),
			ID:                 pgtypeUUID(input.ExpenseID),
		})
		if errors.Is(err, pgx.ErrNoRows) {
			return domainexpense.ErrExpenseNotFound
		}
		if err != nil {
			return err
		}
		read, readErr := r.getExpense(ctx, queries, domainexpense.GetInput{
			ActorUserID: input.ActorUserID, ExpenseID: input.ExpenseID,
		})
		if readErr != nil {
			return readErr
		}
		updated = read

		return nil
	})
	if txErr != nil {
		return domainexpense.Expense{}, fmt.Errorf("set expense receipt: %w", txErr)
	}

	return updated, nil
}

func (r *ExpenseRepositoryImpl) GetExpense(ctx context.Context, input domainexpense.GetInput) (domainexpense.Expense, error) {
	found, err := r.getExpense(ctx, r.queries, input)
	if err != nil {
		return domainexpense.Expense{}, fmt.Errorf("get expense: %w", err)
	}

	return found, nil
}

func (r *ExpenseRepositoryImpl) ListExpenses(ctx context.Context, query domainexpense.ListQuery) (domainexpense.Page, error) {
	limit := query.Limit
	if limit <= 0 {
		limit = defaultListLimit
	}
	params := sqlc.ListExpensesParams{
		ActorUserID:           pgtypeUUID(query.ActorUserID),
		IncludeDeleted:        query.IncludeDeleted,
		PrioritizeItemClaims:  query.PrioritizeItemClaims,
		GroupIDApplied:        query.GroupID != uuid.Nil,
		GroupID:               pgtypeUUID(query.GroupID),
		PersonIDApplied:       query.PersonID != uuid.Nil,
		PersonID:              pgtypeUUID(query.PersonID),
		SearchApplied:         query.Search != "",
		SearchText:            query.Search,
		CategoryApplied:       query.Category != "",
		Category:              string(query.Category),
		IncludeConversionLegs: query.IncludeConversionLegs,
		KindApplied:           query.Kind != "",
		Kind:                  string(query.Kind),
		FromDateApplied:       !query.FromDate.IsZero(),
		FromDate:              query.FromDate,
		ToDateApplied:         !query.ToDate.IsZero(),
		ToDate:                query.ToDate,
		CursorApplied:         query.Cursor != nil,
		LimitCount:            int32(limit + 1),
	}
	if query.Cursor != nil {
		params.CursorDate = query.Cursor.Date
		params.CursorCreatedAt = pgtypeTimestamptz(query.Cursor.CreatedAt)
		params.CursorID = pgtypeUUID(query.Cursor.ID)
		params.CursorPendingItemClaims = query.Cursor.PendingItemClaims
	}

	rows, err := r.queries.ListExpenses(ctx, params)
	if err != nil {
		return domainexpense.Page{}, fmt.Errorf("list expenses: %w", err)
	}

	records := make([]expenseRecord, 0, len(rows))
	for _, row := range rows {
		records = append(records, recordFromListRow(row))
	}
	var nextCursor *domainexpense.Cursor
	if len(records) > limit {
		records = records[:limit]
		last := records[len(records)-1]
		nextCursor = &domainexpense.Cursor{
			Date:              last.ExpenseDate,
			CreatedAt:         timeFromPgtype(last.CreatedAt),
			ID:                uuidFromPgtype(last.ID),
			PendingItemClaims: query.PrioritizeItemClaims && last.NeedsItemClaimConfirmation,
		}
	}
	expenses, hydrateErr := r.hydrate(ctx, r.queries, records)
	if hydrateErr != nil {
		return domainexpense.Page{}, fmt.Errorf("list expenses: %w", hydrateErr)
	}

	return domainexpense.Page{Expenses: expenses, NextCursor: nextCursor}, nil
}

func (r *ExpenseRepositoryImpl) ListExpensesForActorByIDs(ctx context.Context, actorID uuid.UUID, expenseIDs []uuid.UUID) ([]domainexpense.Expense, error) {
	if len(expenseIDs) == 0 {
		return []domainexpense.Expense{}, nil
	}
	rows, err := r.queries.ListExpenseRowsForActorByIDs(ctx, sqlc.ListExpenseRowsForActorByIDsParams{
		ActorUserID: pgtypeUUID(actorID),
		ExpenseIds:  pgtypeUUIDSlice(expenseIDs),
	})
	if err != nil {
		return nil, fmt.Errorf("list expenses by ids: %w", err)
	}
	records := make([]expenseRecord, 0, len(rows))
	for _, row := range rows {
		records = append(records, recordFromIDsRow(row))
	}
	expenses, hydrateErr := r.hydrate(ctx, r.queries, records)
	if hydrateErr != nil {
		return nil, fmt.Errorf("list expenses by ids: %w", hydrateErr)
	}

	return expenses, nil
}

func groupMemberIDs(ctx context.Context, queries *sqlc.Queries, groupID uuid.UUID) ([]uuid.UUID, error) {
	rows, err := queries.ListExpenseGroupMemberIDs(ctx, pgtypeUUID(groupID))
	if err != nil {
		return nil, fmt.Errorf("list group members: %w", err)
	}
	members := make([]uuid.UUID, 0, len(rows))
	for _, row := range rows {
		members = append(members, uuidFromPgtype(row))
	}

	return members, nil
}

func (r *ExpenseRepositoryImpl) ListGroupMemberIDs(ctx context.Context, groupID uuid.UUID) ([]uuid.UUID, error) {
	return groupMemberIDs(ctx, r.queries, groupID)
}

func (r *ExpenseRepositoryImpl) ListPeopleByIDs(ctx context.Context, ids []uuid.UUID) ([]domainuser.User, error) {
	if len(ids) == 0 {
		return []domainuser.User{}, nil
	}
	rows, err := r.queries.ListExpensePeopleByIDs(ctx, pgtypeUUIDSlice(ids))
	if err != nil {
		return nil, fmt.Errorf("list people: %w", err)
	}
	people := make([]domainuser.User, 0, len(rows))
	for _, row := range rows {
		people = append(people, personFromRow(row.ID, row.HasIdentity, row.Email, row.Name, row.AvatarUrl, row.DefaultCurrency, row.CreatedByUserID, row.CreatedAt, row.UpdatedAt, row.DeletedAt))
	}

	return people, nil
}

func (r *ExpenseRepositoryImpl) ListComments(ctx context.Context, userID, expenseID uuid.UUID) ([]domainexpense.Comment, error) {
	rows, err := r.queries.ListExpenseComments(ctx, sqlc.ListExpenseCommentsParams{
		ExpenseID: pgtypeUUID(expenseID),
		UserID:    pgtypeUUID(userID),
	})
	if err != nil {
		return nil, fmt.Errorf("list comments: %w", err)
	}
	comments := make([]domainexpense.Comment, 0, len(rows))
	for _, row := range rows {
		comments = append(comments, domainexpense.Comment{
			ID:        uuidFromPgtype(row.ID),
			ExpenseID: uuidFromPgtype(row.ExpenseID),
			Author:    personFromRow(row.PersonID, row.PersonHasIdentity, row.PersonEmail, row.PersonName, row.PersonAvatarUrl, row.PersonDefaultCurrency, row.PersonCreatedByUserID, row.PersonCreatedAt, row.PersonUpdatedAt, row.PersonDeletedAt),
			Body:      row.Body,
			CreatedAt: timeFromPgtype(row.CreatedAt),
			DeletedAt: timeFromPgtype(row.DeletedAt),
		})
	}

	return comments, nil
}

func (r *ExpenseRepositoryImpl) GetComment(ctx context.Context, expenseID uuid.UUID, commentID uuid.UUID) (domainexpense.Comment, error) {
	row, err := r.queries.GetExpenseComment(ctx, sqlc.GetExpenseCommentParams{
		ID:        pgtypeUUID(commentID),
		ExpenseID: pgtypeUUID(expenseID),
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return domainexpense.Comment{}, fmt.Errorf("get comment: %w", domainexpense.ErrCommentNotFound)
	}
	if err != nil {
		return domainexpense.Comment{}, fmt.Errorf("get comment: %w", err)
	}

	return domainexpense.Comment{
		ID:        uuidFromPgtype(row.ID),
		ExpenseID: uuidFromPgtype(row.ExpenseID),
		Author:    personFromRow(row.PersonID, row.PersonHasIdentity, row.PersonEmail, row.PersonName, row.PersonAvatarUrl, row.PersonDefaultCurrency, row.PersonCreatedByUserID, row.PersonCreatedAt, row.PersonUpdatedAt, row.PersonDeletedAt),
		Body:      row.Body,
		CreatedAt: timeFromPgtype(row.CreatedAt),
		DeletedAt: timeFromPgtype(row.DeletedAt),
	}, nil
}

func (r *ExpenseRepositoryImpl) CreateComment(ctx context.Context, input domainexpense.NewComment, record domainactivity.NewActivity) (domainexpense.Comment, error) {
	var created domainexpense.Comment

	txErr := r.transactor.InTx(ctx, r.queries, func(queries *sqlc.Queries) error {
		if err := queries.CreateExpenseComment(ctx, sqlc.CreateExpenseCommentParams{
			ID:        pgtypeUUID(input.ID),
			ExpenseID: pgtypeUUID(input.ExpenseID),
			UserID:    pgtypeUUID(input.AuthorID),
			Body:      input.Body,
			CreatedAt: pgtypeTimestamptz(input.CreatedAt),
		}); err != nil {
			return err
		}
		if err := r.record(ctx, queries, record); err != nil {
			return err
		}
		row, readErr := queries.GetExpenseComment(ctx, sqlc.GetExpenseCommentParams{
			ID:        pgtypeUUID(input.ID),
			ExpenseID: pgtypeUUID(input.ExpenseID),
		})
		if readErr != nil {
			return readErr
		}
		created = domainexpense.Comment{
			ID:        uuidFromPgtype(row.ID),
			ExpenseID: uuidFromPgtype(row.ExpenseID),
			Author:    personFromRow(row.PersonID, row.PersonHasIdentity, row.PersonEmail, row.PersonName, row.PersonAvatarUrl, row.PersonDefaultCurrency, row.PersonCreatedByUserID, row.PersonCreatedAt, row.PersonUpdatedAt, row.PersonDeletedAt),
			Body:      row.Body,
			CreatedAt: timeFromPgtype(row.CreatedAt),
			DeletedAt: timeFromPgtype(row.DeletedAt),
		}
		return nil
	})
	if txErr != nil {
		return domainexpense.Comment{}, fmt.Errorf("create comment: %w", txErr)
	}

	return created, nil
}

func (r *ExpenseRepositoryImpl) DeleteComment(ctx context.Context, input domainexpense.CommentDeletion) error {
	txErr := r.transactor.InTx(ctx, r.queries, func(queries *sqlc.Queries) error {
		deleted, err := queries.DeleteExpenseComment(ctx, sqlc.DeleteExpenseCommentParams{
			ID:        pgtypeUUID(input.CommentID),
			ExpenseID: pgtypeUUID(input.ExpenseID),
			DeletedAt: pgtypeTimestamptz(input.DeletedAt),
		})
		if err != nil {
			return err
		}
		if deleted == 0 {
			return domainexpense.ErrCommentNotFound
		}
		if err := r.activities.RedactCommentTx(ctx, queries, input.ExpenseID, input.CommentID); err != nil {
			return err
		}

		return nil
	})
	if txErr != nil {
		return fmt.Errorf("delete comment: %w", txErr)
	}

	return nil
}

// CreateInstanceTx copies a recurring template onto its due date inside the
// caller's transaction, with the schedule id and an expense_created activity
// whose actor is the schedule creator.
func (r *ExpenseRepositoryImpl) CreateInstanceTx(ctx context.Context, queries *sqlc.Queries, input domainexpense.Instance) (domainexpense.Expense, error) {
	templateRow, err := queries.GetExpenseRow(ctx, pgtypeUUID(input.TemplateExpenseID))
	if errors.Is(err, pgx.ErrNoRows) {
		return domainexpense.Expense{}, domainexpense.ErrExpenseNotFound
	}
	if err != nil {
		return domainexpense.Expense{}, err
	}
	if templateRow.DeletedAt.Valid {
		return domainexpense.Expense{}, domainexpense.ErrExpenseNotFound
	}
	hydrated, hydrateErr := r.hydrate(ctx, queries, []expenseRecord{recordFromExpenseRow(templateRow)})
	if hydrateErr != nil {
		return domainexpense.Expense{}, hydrateErr
	}
	template := hydrated[0]
	var members []uuid.UUID
	if template.GroupID != uuid.Nil {
		loaded, memberErr := groupMemberIDs(ctx, queries, template.GroupID)
		if memberErr != nil {
			return domainexpense.Expense{}, memberErr
		}
		members = loaded
	}
	// A person who left the group or deleted their account must not be charged again.
	if _, found := template.DepartedPerson(members); found {
		return domainexpense.Expense{}, domainexpense.ErrTemplateHasDepartedPerson
	}
	instance, buildErr := instanceFromTemplate(template, input)
	if buildErr != nil {
		return domainexpense.Expense{}, buildErr
	}
	instance.ModerateText(ctx, nil)
	if instance.GroupID == uuid.Nil {
		people := instance.InvolvedPersonIDs()
		ids := make([]pgtype.UUID, len(people))
		for i, person := range people {
			ids[i] = pgtype.UUID{Bytes: person, Valid: true}
		}
		blockedPairs, blockErr := queries.ListBlockedPairsAmong(ctx, ids)
		if blockErr != nil {
			return domainexpense.Expense{}, blockErr
		}
		if len(blockedPairs) > 0 {
			return domainexpense.Expense{}, domainexpense.ErrRecurringOccurrenceBlocked
		}
	}
	if err := insertExpense(ctx, queries, instance); err != nil {
		return domainexpense.Expense{}, err
	}
	recipients := append(instance.InvolvedPersonIDs(), members...)
	activityID, idErr := uuid.NewV7()
	if idErr != nil {
		return domainexpense.Expense{}, idErr
	}
	if err := r.record(ctx, queries, domainactivity.NewActivity{
		ID:          activityID,
		ActorUserID: input.ActorUserID,
		Kind:        domainactivity.KindExpenseCreated,
		GroupID:     instance.GroupID,
		ExpenseID:   instance.ID,
		CreatedAt:   input.CreatedAt,
		Recipients:  recipients,
		Payload: domainactivity.Payload{
			ExpenseDescription: instance.Description,
			TotalMinor:         &instance.TotalMinor,
			Currency:           instance.Currency.String(),
		},
	}); err != nil {
		return domainexpense.Expense{}, err
	}
	instanceRow, rowErr := queries.GetExpenseRow(ctx, pgtypeUUID(instance.ID))
	if rowErr != nil {
		return domainexpense.Expense{}, rowErr
	}
	created, createdErr := r.hydrate(ctx, queries, []expenseRecord{recordFromExpenseRow(instanceRow)})
	if createdErr != nil {
		return domainexpense.Expense{}, createdErr
	}

	return created[0], nil
}

func syncTemplateSchedule(ctx context.Context, queries *sqlc.Queries, input domainexpense.Expense, previousDate time.Time) error {
	actionDay := time.Date(input.UpdatedAt.Year(), input.UpdatedAt.Month(), input.UpdatedAt.Day(), 0, 0, 0, 0, time.UTC)
	schedule, err := queries.GetActiveRecurringScheduleByTemplate(ctx, pgtypeUUID(input.ID))
	if errors.Is(err, pgx.ErrNoRows) {
		if !input.Repeat.Active() {
			return nil
		}
		scheduleInput, inputErr := domainexpense.NewTemplateSchedule(input.ID, input.UpdatedBy.ID, input.Repeat, input.Date, input.UpdatedAt)
		if inputErr != nil {
			return inputErr
		}
		nextDate, nextErr := nextUnplayedDate(ctx, queries, input.ID, input.Repeat, input.Repeat.Next(input.Date), actionDay)
		if nextErr != nil {
			return nextErr
		}
		scheduleInput.NextDate = nextDate
		return insertSchedule(ctx, queries, scheduleInput)
	}
	if err != nil {
		return fmt.Errorf("get recurring schedule: %w", err)
	}
	locked, lockErr := queries.LockRecurringSchedule(ctx, schedule.ID)
	if errors.Is(lockErr, pgx.ErrNoRows) {
		return nil
	}
	if lockErr != nil {
		return fmt.Errorf("lock recurring schedule: %w", lockErr)
	}
	if !input.Repeat.Active() {
		if _, err := queries.StopRecurringSchedule(ctx, sqlc.StopRecurringScheduleParams{
			ID:        locked.ID,
			StoppedAt: pgtypeTimestamptz(input.UpdatedAt),
		}); err != nil {
			return fmt.Errorf("stop recurring schedule: %w", err)
		}
		return nil
	}
	if schedule.Frequency == string(input.Repeat) && previousDate.Equal(input.Date) {
		return nil
	}
	nextDate, nextErr := nextUnplayedDate(ctx, queries, input.ID, input.Repeat, input.Repeat.Next(input.Date), actionDay)
	if nextErr != nil {
		return nextErr
	}
	if _, err := queries.UpdateRecurringSchedule(ctx, sqlc.UpdateRecurringScheduleParams{
		ID:        locked.ID,
		Frequency: string(input.Repeat),
		NextDate:  nextDate,
	}); err != nil {
		return fmt.Errorf("reschedule recurring template: %w", err)
	}

	return nil
}

func stopActiveSchedule(ctx context.Context, queries *sqlc.Queries, expenseID uuid.UUID, stoppedAt time.Time) error {
	schedule, err := queries.GetActiveRecurringScheduleByTemplate(ctx, pgtypeUUID(expenseID))
	if errors.Is(err, pgx.ErrNoRows) {
		return nil
	}
	if err != nil {
		return fmt.Errorf("get recurring schedule: %w", err)
	}
	locked, lockErr := queries.LockRecurringSchedule(ctx, schedule.ID)
	if errors.Is(lockErr, pgx.ErrNoRows) {
		return nil
	}
	if lockErr != nil {
		return fmt.Errorf("lock recurring schedule: %w", lockErr)
	}
	if _, err := queries.StopRecurringSchedule(ctx, sqlc.StopRecurringScheduleParams{
		ID:        locked.ID,
		StoppedAt: pgtypeTimestamptz(stoppedAt),
	}); err != nil {
		return fmt.Errorf("stop recurring schedule: %w", err)
	}

	return nil
}

func reopenScheduleStoppedAt(ctx context.Context, queries *sqlc.Queries, expenseID uuid.UUID, stoppedAt time.Time, restoredAt time.Time) error {
	schedule, err := queries.GetStoppedRecurringScheduleByTemplateAndStoppedAt(ctx, sqlc.GetStoppedRecurringScheduleByTemplateAndStoppedAtParams{
		TemplateExpenseID: pgtypeUUID(expenseID),
		StoppedAt:         pgtypeTimestamptz(stoppedAt),
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return nil
	}
	if err != nil {
		return fmt.Errorf("get stopped recurring schedule: %w", err)
	}
	repeat := domainexpense.Repeat(schedule.Frequency)
	if !repeat.Active() {
		return nil
	}
	restoreDate := time.Date(restoredAt.Year(), restoredAt.Month(), restoredAt.Day(), 0, 0, 0, 0, time.UTC)
	nextDate, nextErr := nextUnplayedDate(ctx, queries, expenseID, repeat, schedule.NextDate, restoreDate)
	if nextErr != nil {
		return nextErr
	}
	if _, err := queries.ReopenRecurringSchedule(ctx, sqlc.ReopenRecurringScheduleParams{
		ID:       schedule.ID,
		NextDate: nextDate,
	}); err != nil {
		return fmt.Errorf("reopen recurring schedule: %w", err)
	}

	return nil
}

// nextUnplayedDate is the first occurrence at or after start that the runner
// has not created yet for any of the template's schedules and that is not
// before floor. The latest copy, deleted or not, covers its own period, so
// the next date has to land after the period that copy ends.
func nextUnplayedDate(ctx context.Context, queries *sqlc.Queries, templateExpenseID uuid.UUID, repeat domainexpense.Repeat, start time.Time, floor time.Time) (time.Time, error) {
	last, err := queries.LatestRecurringInstanceDateByTemplate(ctx, pgtypeUUID(templateExpenseID))
	var lastPlayed time.Time
	switch {
	case errors.Is(err, pgx.ErrNoRows):
	case err != nil:
		return time.Time{}, fmt.Errorf("get latest recurring instance: %w", err)
	default:
		lastPlayed = last
	}

	return domainexpense.NextUnplayedOccurrence(repeat, start, lastPlayed, floor), nil
}

func (r *ExpenseRepositoryImpl) record(ctx context.Context, queries *sqlc.Queries, record domainactivity.NewActivity) error {
	if _, err := r.activities.RecordTx(ctx, queries, record); err != nil {
		return fmt.Errorf("record expense activity: %w", err)
	}

	return nil
}

func (r *ExpenseRepositoryImpl) getExpense(ctx context.Context, queries *sqlc.Queries, input domainexpense.GetInput) (domainexpense.Expense, error) {
	row, err := queries.GetExpenseForActor(ctx, sqlc.GetExpenseForActorParams{
		ActorUserID:    pgtypeUUID(input.ActorUserID),
		ExpenseID:      pgtypeUUID(input.ExpenseID),
		IncludeDeleted: input.IncludeDeleted,
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return domainexpense.Expense{}, domainexpense.ErrExpenseNotFound
	}
	if err != nil {
		return domainexpense.Expense{}, err
	}
	hydrated, hydrateErr := r.hydrate(ctx, queries, []expenseRecord{recordFromGetRow(row)})
	if hydrateErr != nil {
		return domainexpense.Expense{}, hydrateErr
	}

	return hydrated[0], nil
}

func (r *ExpenseRepositoryImpl) hydrate(ctx context.Context, queries *sqlc.Queries, records []expenseRecord) ([]domainexpense.Expense, error) {
	expenses := make([]domainexpense.Expense, 0, len(records))
	if len(records) == 0 {
		return expenses, nil
	}
	ids := make([]pgtype.UUID, 0, len(records))
	byID := make(map[uuid.UUID]*domainexpense.Expense, len(records))
	personIDs := make([]uuid.UUID, 0, len(records)*2)
	for _, record := range records {
		ids = append(ids, record.ID)
		expense := baseExpense(record)
		expenses = append(expenses, expense)
		byID[expense.ID] = &expenses[len(expenses)-1]
		personIDs = append(personIDs, uuidFromPgtype(record.CreatedByUserID), uuidFromPgtype(record.UpdatedByUserID))
	}

	payers, err := queries.ListExpensePayersByExpenseIDs(ctx, ids)
	if err != nil {
		return nil, fmt.Errorf("list expense payers: %w", err)
	}
	for _, row := range payers {
		expense, ok := byID[uuidFromPgtype(row.ExpenseID)]
		if !ok {
			continue
		}
		expense.Payers = append(expense.Payers, domainexpense.Payer{
			Person:    personFromRow(row.PersonID, row.PersonHasIdentity, row.PersonEmail, row.PersonName, row.PersonAvatarUrl, row.PersonDefaultCurrency, row.PersonCreatedByUserID, row.PersonCreatedAt, row.PersonUpdatedAt, row.PersonDeletedAt),
			PaidMinor: row.PaidMinor,
		})
	}

	shares, err := queries.ListExpenseSharesByExpenseIDs(ctx, ids)
	if err != nil {
		return nil, fmt.Errorf("list expense shares: %w", err)
	}
	for _, row := range shares {
		expense, ok := byID[uuidFromPgtype(row.ExpenseID)]
		if !ok {
			continue
		}
		expense.Shares = append(expense.Shares, domainexpense.Share{
			Person:    personFromRow(row.PersonID, row.PersonHasIdentity, row.PersonEmail, row.PersonName, row.PersonAvatarUrl, row.PersonDefaultCurrency, row.PersonCreatedByUserID, row.PersonCreatedAt, row.PersonUpdatedAt, row.PersonDeletedAt),
			OwedMinor: row.OwedMinor,
			Value:     numericText(row.InputValue),
		})
	}

	items, err := queries.ListExpenseItemsByExpenseIDs(ctx, ids)
	if err != nil {
		return nil, fmt.Errorf("list expense items: %w", err)
	}
	itemsByID := make(map[uuid.UUID]*domainexpense.Item, len(items))
	for _, row := range items {
		expense, ok := byID[uuidFromPgtype(row.ExpenseID)]
		if !ok {
			continue
		}
		expense.Items = append(expense.Items, domainexpense.Item{
			ID:          uuidFromPgtype(row.ID),
			Name:        row.Name,
			AmountMinor: row.AmountMinor,
		})
	}
	for expenseIndex := range expenses {
		for itemIndex := range expenses[expenseIndex].Items {
			item := &expenses[expenseIndex].Items[itemIndex]
			itemsByID[item.ID] = item
		}
	}

	assignees, err := queries.ListExpenseItemAssigneesByExpenseIDs(ctx, ids)
	if err != nil {
		return nil, fmt.Errorf("list expense item assignees: %w", err)
	}
	for _, row := range assignees {
		item, ok := itemsByID[uuidFromPgtype(row.ItemID)]
		if !ok {
			continue
		}
		item.People = append(item.People, personFromRow(row.PersonID, row.PersonHasIdentity, row.PersonEmail, row.PersonName, row.PersonAvatarUrl, row.PersonDefaultCurrency, row.PersonCreatedByUserID, row.PersonCreatedAt, row.PersonUpdatedAt, row.PersonDeletedAt))
	}

	people, err := queries.ListExpensePeopleByIDs(ctx, pgtypeUUIDSlice(personIDs))
	if err != nil {
		return nil, fmt.Errorf("list expense people: %w", err)
	}
	peopleByID := make(map[uuid.UUID]domainuser.User, len(people))
	for _, row := range people {
		peopleByID[uuidFromPgtype(row.ID)] = personFromRow(row.ID, row.HasIdentity, row.Email, row.Name, row.AvatarUrl, row.DefaultCurrency, row.CreatedByUserID, row.CreatedAt, row.UpdatedAt, row.DeletedAt)
	}
	for index := range expenses {
		expenses[index].CreatedBy = peopleByID[expenses[index].CreatedBy.ID]
		expenses[index].UpdatedBy = peopleByID[expenses[index].UpdatedBy.ID]
	}

	return expenses, nil
}

func baseExpense(record expenseRecord) domainexpense.Expense {
	return domainexpense.Expense{
		ID:                         uuidFromPgtype(record.ID),
		Kind:                       domainexpense.Kind(record.Kind),
		GroupID:                    uuidFromPgtype(record.GroupID),
		GroupName:                  record.GroupName,
		Description:                record.Description,
		Category:                   domaincategory.ID(record.Category),
		Currency:                   domainmoney.Currency(record.Currency),
		TotalMinor:                 record.TotalMinor,
		SplitMethod:                domainsplit.Method(record.SplitMethod),
		ExtrasMinor:                record.ExtrasMinor,
		Date:                       record.ExpenseDate,
		Notes:                      record.Notes,
		ReceiptPath:                textFromPgtype(record.ReceiptPath),
		ReceiptContentType:         textFromPgtype(record.ReceiptContentType),
		RecurringScheduleID:        uuidFromPgtype(record.RecurringScheduleID),
		ConversionID:               uuidFromPgtype(record.ConversionID),
		ConversionRatesDate:        record.RatesDate,
		Repeat:                     domainexpense.Repeat(record.Repeat),
		CommentCount:               int(record.CommentCount),
		MyEffectMinor:              record.MyEffectMinor,
		LetPeopleClaimItems:        record.LetPeopleClaimItems,
		NeedsItemClaimConfirmation: record.NeedsItemClaimConfirmation,
		CreatedBy:                  domainuser.User{ID: uuidFromPgtype(record.CreatedByUserID)},
		UpdatedBy:                  domainuser.User{ID: uuidFromPgtype(record.UpdatedByUserID)},
		CreatedAt:                  timeFromPgtype(record.CreatedAt),
		UpdatedAt:                  timeFromPgtype(record.UpdatedAt),
		DeletedAt:                  timeFromPgtype(record.DeletedAt),
		Payers:                     []domainexpense.Payer{},
		Shares:                     []domainexpense.Share{},
		Items:                      []domainexpense.Item{},
	}
}

func insertExpense(ctx context.Context, queries *sqlc.Queries, input domainexpense.Expense) error {
	_, err := queries.CreateExpense(ctx, sqlc.CreateExpenseParams{
		ID:                  pgtypeUUID(input.ID),
		GroupID:             pgtypeUUID(input.GroupID),
		Kind:                string(input.Kind),
		Description:         input.Description,
		Category:            string(input.Category),
		Currency:            input.Currency.String(),
		TotalMinor:          input.TotalMinor,
		SplitMethod:         string(input.SplitMethod),
		ExtrasMinor:         input.ExtrasMinor,
		LetPeopleClaimItems: input.LetPeopleClaimItems,
		ExpenseDate:         input.Date,
		Notes:               input.Notes,
		RecurringScheduleID: pgtypeUUID(input.RecurringScheduleID),
		ConversionID:        pgtypeUUID(input.ConversionID),
		CreatedByUserID:     pgtypeUUID(input.CreatedBy.ID),
		UpdatedByUserID:     pgtypeUUID(input.UpdatedBy.ID),
		CreatedAt:           pgtypeTimestamptz(input.CreatedAt),
		UpdatedAt:           pgtypeTimestamptz(input.UpdatedAt),
	})
	if err != nil {
		return err
	}
	if err := insertExpenseRows(ctx, queries, input); err != nil {
		return err
	}
	if err := ensureFriendPairs(ctx, queries, input.InvolvedPersonIDs()); err != nil {
		return err
	}

	return nil
}

func insertSchedule(ctx context.Context, queries *sqlc.Queries, schedule domainexpense.ScheduleInput) error {
	_, err := queries.CreateRecurringSchedule(ctx, sqlc.CreateRecurringScheduleParams{
		ID:                pgtypeUUID(schedule.ID),
		TemplateExpenseID: pgtypeUUID(schedule.TemplateExpenseID),
		Frequency:         string(schedule.Frequency),
		NextDate:          schedule.NextDate,
		CreatedByUserID:   pgtypeUUID(schedule.CreatedByUserID),
		CreatedAt:         pgtypeTimestamptz(schedule.CreatedAt),
	})
	return err
}

func attachSchedule(ctx context.Context, queries *sqlc.Queries, expenseID uuid.UUID, schedule domainexpense.ScheduleInput) error {
	if err := insertSchedule(ctx, queries, schedule); err != nil {
		return err
	}

	return queries.SetExpenseRecurringSchedule(ctx, sqlc.SetExpenseRecurringScheduleParams{
		RecurringScheduleID: pgtypeUUID(schedule.ID),
		ID:                  pgtypeUUID(expenseID),
	})
}

func insertExpenseRows(ctx context.Context, queries *sqlc.Queries, input domainexpense.Expense) error {
	for _, payer := range input.Payers {
		if err := queries.CreateExpensePayer(ctx, sqlc.CreateExpensePayerParams{
			ExpenseID: pgtypeUUID(input.ID),
			UserID:    pgtypeUUID(payer.Person.ID),
			PaidMinor: payer.PaidMinor,
		}); err != nil {
			return err
		}
	}
	for _, share := range input.Shares {
		if err := queries.CreateExpenseShare(ctx, sqlc.CreateExpenseShareParams{
			ExpenseID:  pgtypeUUID(input.ID),
			UserID:     pgtypeUUID(share.Person.ID),
			OwedMinor:  share.OwedMinor,
			InputValue: share.Value,
		}); err != nil {
			return err
		}
	}
	for position, item := range input.Items {
		if err := queries.CreateExpenseItem(ctx, sqlc.CreateExpenseItemParams{
			ID:          pgtypeUUID(item.ID),
			ExpenseID:   pgtypeUUID(input.ID),
			Position:    int32(position),
			Name:        item.Name,
			AmountMinor: item.AmountMinor,
		}); err != nil {
			return err
		}
		for _, person := range item.People {
			if err := queries.CreateExpenseItemAssignee(ctx, sqlc.CreateExpenseItemAssigneeParams{
				ItemID: pgtypeUUID(item.ID),
				UserID: pgtypeUUID(person.ID),
			}); err != nil {
				return err
			}
		}
	}

	return nil
}

func replaceExpenseRows(ctx context.Context, queries *sqlc.Queries, input domainexpense.Expense) error {
	if err := queries.DeleteExpensePayers(ctx, pgtypeUUID(input.ID)); err != nil {
		return err
	}
	if err := queries.DeleteExpenseShares(ctx, pgtypeUUID(input.ID)); err != nil {
		return err
	}
	if err := queries.DeleteExpenseItems(ctx, pgtypeUUID(input.ID)); err != nil {
		return err
	}
	if err := insertExpenseRows(ctx, queries, input); err != nil {
		return err
	}
	if err := ensureFriendPairs(ctx, queries, input.InvolvedPersonIDs()); err != nil {
		return err
	}

	return nil
}

func ensureFriendPairs(ctx context.Context, queries *sqlc.Queries, people []uuid.UUID) error {
	ids := make([]pgtype.UUID, 0, len(people))
	for _, personID := range people {
		ids = append(ids, pgtypeUUID(personID))
	}

	return queries.CreateExpenseFriendships(ctx, ids)
}

func instanceFromTemplate(template domainexpense.Expense, input domainexpense.Instance) (domainexpense.Expense, error) {
	instance := template
	instance.ID = input.ID
	instance.Date = time.Date(input.Date.Year(), input.Date.Month(), input.Date.Day(), 0, 0, 0, 0, time.UTC)
	instance.RecurringScheduleID = input.RecurringScheduleID
	instance.Repeat = domainexpense.RepeatNone
	instance.ReceiptPath = ""
	instance.ReceiptContentType = ""
	instance.GroupName = ""
	instance.CommentCount = 0
	instance.MyEffectMinor = 0
	instance.DeletedAt = time.Time{}
	instance.CreatedBy = domainuser.User{ID: input.ActorUserID}
	instance.UpdatedBy = domainuser.User{ID: input.ActorUserID}
	instance.CreatedAt = input.CreatedAt
	instance.UpdatedAt = input.CreatedAt
	instance.Payers = append([]domainexpense.Payer(nil), template.Payers...)
	instance.Shares = append([]domainexpense.Share(nil), template.Shares...)
	instance.Items = make([]domainexpense.Item, 0, len(template.Items))
	for _, item := range template.Items {
		itemID, err := uuid.NewV7()
		if err != nil {
			return domainexpense.Expense{}, err
		}
		copied := item
		copied.ID = itemID
		copied.People = append([]domainuser.User(nil), item.People...)
		instance.Items = append(instance.Items, copied)
	}

	return instance, nil
}

const defaultListLimit = 50
