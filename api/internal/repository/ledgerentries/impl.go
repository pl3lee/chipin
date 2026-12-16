package ledgerentries

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	domainbalance "github.com/pl3lee/chipin/api/internal/domain/balance"
	"github.com/pl3lee/chipin/api/internal/domain/category"
	domainexpense "github.com/pl3lee/chipin/api/internal/domain/expense"
	domaingroup "github.com/pl3lee/chipin/api/internal/domain/group"
	"github.com/pl3lee/chipin/api/internal/domain/money"
	"github.com/pl3lee/chipin/api/internal/domain/split"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	sqlc "github.com/pl3lee/chipin/api/internal/repository/db/sqlc"
)

type LedgerEntryRepositoryImpl struct {
	queries *sqlc.Queries
}

func NewLedgerEntryRepository(queries *sqlc.Queries) *LedgerEntryRepositoryImpl {
	return &LedgerEntryRepositoryImpl{queries: queries}
}

// WithQueries reads inside the caller's transaction instead of the pool.
func (r *LedgerEntryRepositoryImpl) WithQueries(queries *sqlc.Queries) *LedgerEntryRepositoryImpl {
	return &LedgerEntryRepositoryImpl{queries: queries}
}

func (r *LedgerEntryRepositoryImpl) ListEntriesByGroup(ctx context.Context, groupID uuid.UUID) ([]domainbalance.Entry, error) {
	rows, err := r.queries.LedgerListEntriesByGroup(ctx, pgtypeUUID(groupID))
	if err != nil {
		return nil, fmt.Errorf("list group entries: %w", err)
	}
	headers := make([]entryHeader, 0, len(rows))
	for _, row := range rows {
		headers = append(headers, entryHeader{
			id:       uuidFromPgtype(row.ID),
			groupID:  uuidFromPgtype(row.GroupID),
			kind:     row.Kind,
			category: row.Category,
			currency: row.Currency,
			date:     row.ExpenseDate,
		})
	}
	return r.loadEntries(ctx, headers)
}

func (r *LedgerEntryRepositoryImpl) ListEntriesForPerson(ctx context.Context, personID uuid.UUID) ([]domainbalance.Entry, error) {
	rows, err := r.queries.LedgerListEntriesForPerson(ctx, pgtypeUUID(personID))
	if err != nil {
		return nil, fmt.Errorf("list entries for person: %w", err)
	}
	headers := make([]entryHeader, 0, len(rows))
	for _, row := range rows {
		headers = append(headers, entryHeader{
			id:       uuidFromPgtype(row.ID),
			groupID:  uuidFromPgtype(row.GroupID),
			kind:     row.Kind,
			category: row.Category,
			currency: row.Currency,
			date:     row.ExpenseDate,
		})
	}
	return r.loadEntries(ctx, headers)
}

func (r *LedgerEntryRepositoryImpl) GetGroup(ctx context.Context, groupID uuid.UUID) (domaingroup.Group, error) {
	row, err := r.queries.LedgerGetGroup(ctx, pgtypeUUID(groupID))
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return domaingroup.Group{}, fmt.Errorf("get group: %w", domaingroup.ErrGroupNotFound)
		}
		return domaingroup.Group{}, fmt.Errorf("get group: %w", err)
	}
	return domaingroup.Group{
		ID:              uuidFromPgtype(row.ID),
		Name:            row.Name,
		DefaultCurrency: money.Currency(row.DefaultCurrency),
		SimplifyDebts:   row.SimplifyDebts,
	}, nil
}

func (r *LedgerEntryRepositoryImpl) ListGroupsForPerson(ctx context.Context, personID uuid.UUID) ([]domaingroup.Group, error) {
	rows, err := r.queries.LedgerListGroupsForPerson(ctx, pgtypeUUID(personID))
	if err != nil {
		return nil, fmt.Errorf("list groups for person: %w", err)
	}
	groups := make([]domaingroup.Group, 0, len(rows))
	for _, row := range rows {
		groups = append(groups, domaingroup.Group{
			ID:              uuidFromPgtype(row.ID),
			Name:            row.Name,
			DefaultCurrency: money.Currency(row.DefaultCurrency),
			SimplifyDebts:   row.SimplifyDebts,
		})
	}
	return groups, nil
}

func (r *LedgerEntryRepositoryImpl) ListGroupMembers(ctx context.Context, groupID uuid.UUID) ([]domainuser.User, error) {
	rows, err := r.queries.LedgerListGroupMembers(ctx, pgtypeUUID(groupID))
	if err != nil {
		return nil, fmt.Errorf("list group members: %w", err)
	}
	members := make([]domainuser.User, 0, len(rows))
	for _, row := range rows {
		members = append(members, toDomainUser(row.ID, row.Email, row.HasIdentity, row.Name, row.AvatarUrl, row.DefaultCurrency, row.CreatedByUserID, row.CreatedAt, row.UpdatedAt, row.DeletedAt))
	}
	return members, nil
}

func (r *LedgerEntryRepositoryImpl) ListFriends(ctx context.Context, personID uuid.UUID) ([]domainuser.User, error) {
	rows, err := r.queries.LedgerListFriends(ctx, pgtypeUUID(personID))
	if err != nil {
		return nil, fmt.Errorf("list friends: %w", err)
	}
	friends := make([]domainuser.User, 0, len(rows))
	for _, row := range rows {
		friends = append(friends, toDomainUser(row.ID, row.Email, row.HasIdentity, row.Name, row.AvatarUrl, row.DefaultCurrency, row.CreatedByUserID, row.CreatedAt, row.UpdatedAt, row.DeletedAt))
	}
	return friends, nil
}

func (r *LedgerEntryRepositoryImpl) GetPerson(ctx context.Context, personID uuid.UUID) (domainuser.User, error) {
	row, err := r.queries.LedgerGetPerson(ctx, pgtypeUUID(personID))
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return domainuser.User{}, fmt.Errorf("get person: %w", domainuser.ErrUserNotFound)
		}
		return domainuser.User{}, fmt.Errorf("get person: %w", err)
	}
	return toDomainUser(row.ID, row.Email, row.HasIdentity, row.Name, row.AvatarUrl, row.DefaultCurrency, row.CreatedByUserID, row.CreatedAt, row.UpdatedAt, row.DeletedAt), nil
}

func (r *LedgerEntryRepositoryImpl) ListPersons(ctx context.Context, personIDs []uuid.UUID) ([]domainuser.User, error) {
	if len(personIDs) == 0 {
		return nil, nil
	}
	rows, err := r.queries.LedgerListPersonsByIDs(ctx, pgtypeUUIDs(personIDs))
	if err != nil {
		return nil, fmt.Errorf("list persons: %w", err)
	}
	persons := make([]domainuser.User, 0, len(rows))
	for _, row := range rows {
		persons = append(persons, toDomainUser(row.ID, row.Email, row.HasIdentity, row.Name, row.AvatarUrl, row.DefaultCurrency, row.CreatedByUserID, row.CreatedAt, row.UpdatedAt, row.DeletedAt))
	}
	return persons, nil
}

func (r *LedgerEntryRepositoryImpl) ListExpenseRecords(ctx context.Context, userID uuid.UUID, expenseIDs []uuid.UUID) ([]domainexpense.Expense, error) {
	if len(expenseIDs) == 0 {
		return nil, nil
	}
	ids := pgtypeUUIDs(expenseIDs)
	rows, err := r.queries.LedgerListExpenseRecords(ctx, sqlc.LedgerListExpenseRecordsParams{
		ExpenseIds: ids,
		UserID:     pgtypeUUID(userID),
	})
	if err != nil {
		return nil, fmt.Errorf("list expense records: %w", err)
	}
	if len(rows) == 0 {
		return nil, nil
	}

	payers, err := r.queries.LedgerListExpenseRecordPayers(ctx, ids)
	if err != nil {
		return nil, fmt.Errorf("list expense record payers: %w", err)
	}
	shares, err := r.queries.LedgerListExpenseRecordShares(ctx, ids)
	if err != nil {
		return nil, fmt.Errorf("list expense record shares: %w", err)
	}
	items, err := r.queries.LedgerListExpenseRecordItems(ctx, ids)
	if err != nil {
		return nil, fmt.Errorf("list expense record items: %w", err)
	}
	assignees, err := r.queries.LedgerListExpenseItemAssignees(ctx, ids)
	if err != nil {
		return nil, fmt.Errorf("list expense item assignees: %w", err)
	}

	personIDs := make([]uuid.UUID, 0, len(rows))
	seenPerson := make(map[uuid.UUID]struct{}, len(rows))
	addPerson := func(id uuid.UUID) {
		if id == uuid.Nil {
			return
		}
		if _, ok := seenPerson[id]; ok {
			return
		}
		seenPerson[id] = struct{}{}
		personIDs = append(personIDs, id)
	}
	for _, row := range rows {
		addPerson(uuidFromPgtype(row.CreatedByUserID))
		addPerson(uuidFromPgtype(row.UpdatedByUserID))
	}
	for _, row := range payers {
		addPerson(uuidFromPgtype(row.UserID))
	}
	for _, row := range shares {
		addPerson(uuidFromPgtype(row.UserID))
	}
	for _, row := range assignees {
		addPerson(uuidFromPgtype(row.UserID))
	}
	personRows, err := r.queries.LedgerListPersonsByIDs(ctx, pgtypeUUIDs(personIDs))
	if err != nil {
		return nil, fmt.Errorf("list expense record persons: %w", err)
	}
	persons := make(map[uuid.UUID]domainuser.User, len(personRows))
	for _, row := range personRows {
		persons[uuidFromPgtype(row.ID)] = toDomainUser(row.ID, row.Email, row.HasIdentity, row.Name, row.AvatarUrl, row.DefaultCurrency, row.CreatedByUserID, row.CreatedAt, row.UpdatedAt, row.DeletedAt)
	}

	payersByExpense := make(map[uuid.UUID][]domainexpense.Payer)
	for _, row := range payers {
		expenseID := uuidFromPgtype(row.ExpenseID)
		payersByExpense[expenseID] = append(payersByExpense[expenseID], domainexpense.Payer{
			Person:    persons[uuidFromPgtype(row.UserID)],
			PaidMinor: row.PaidMinor,
		})
	}
	sharesByExpense := make(map[uuid.UUID][]domainexpense.Share)
	for _, row := range shares {
		expenseID := uuidFromPgtype(row.ExpenseID)
		sharesByExpense[expenseID] = append(sharesByExpense[expenseID], domainexpense.Share{
			Person:    persons[uuidFromPgtype(row.UserID)],
			OwedMinor: row.OwedMinor,
			Value:     numericString(row.InputValue),
		})
	}
	assigneesByItem := make(map[uuid.UUID][]domainuser.User)
	for _, row := range assignees {
		itemID := uuidFromPgtype(row.ItemID)
		assigneesByItem[itemID] = append(assigneesByItem[itemID], persons[uuidFromPgtype(row.UserID)])
	}
	itemsByExpense := make(map[uuid.UUID][]domainexpense.Item)
	for _, row := range items {
		expenseID := uuidFromPgtype(row.ExpenseID)
		itemID := uuidFromPgtype(row.ID)
		itemsByExpense[expenseID] = append(itemsByExpense[expenseID], domainexpense.Item{
			ID:          itemID,
			Name:        row.Name,
			AmountMinor: row.AmountMinor,
			People:      assigneesByItem[itemID],
		})
	}

	recordsByID := make(map[uuid.UUID]domainexpense.Expense, len(rows))
	for _, row := range rows {
		id := uuidFromPgtype(row.ID)
		recordsByID[id] = domainexpense.Expense{
			ID:                  id,
			Kind:                domainexpense.Kind(row.Kind),
			GroupID:             uuidFromPgtype(row.GroupID),
			GroupName:           row.GroupName,
			Description:         row.Description,
			Category:            category.ID(row.Category),
			Currency:            money.Currency(row.Currency),
			TotalMinor:          row.TotalMinor,
			SplitMethod:         split.Method(row.SplitMethod),
			ExtrasMinor:         row.ExtrasMinor,
			Date:                row.ExpenseDate,
			Notes:               row.Notes,
			ReceiptPath:         textFromPgtype(row.ReceiptPath),
			RecurringScheduleID: uuidFromPgtype(row.RecurringScheduleID),
			Repeat:              domainexpense.Repeat(row.RepeatFrequency),
			CommentCount:        int(row.CommentCount),
			Payers:              payersByExpense[id],
			Shares:              sharesByExpense[id],
			Items:               itemsByExpense[id],
			CreatedBy:           persons[uuidFromPgtype(row.CreatedByUserID)],
			UpdatedBy:           persons[uuidFromPgtype(row.UpdatedByUserID)],
			CreatedAt:           timeFromPgtype(row.CreatedAt),
			UpdatedAt:           timeFromPgtype(row.UpdatedAt),
			DeletedAt:           timeFromPgtype(row.DeletedAt),
		}
	}

	records := make([]domainexpense.Expense, 0, len(expenseIDs))
	for _, expenseID := range expenseIDs {
		record, ok := recordsByID[expenseID]
		if !ok {
			continue
		}
		records = append(records, record)
	}
	return records, nil
}

type entryHeader struct {
	id       uuid.UUID
	groupID  uuid.UUID
	kind     string
	category string
	currency string
	date     time.Time
}

func (r *LedgerEntryRepositoryImpl) loadEntries(ctx context.Context, headers []entryHeader) ([]domainbalance.Entry, error) {
	if len(headers) == 0 {
		return nil, nil
	}
	ids := make([]uuid.UUID, 0, len(headers))
	for _, header := range headers {
		ids = append(ids, header.id)
	}
	payerRows, err := r.queries.LedgerListEntryPayers(ctx, pgtypeUUIDs(ids))
	if err != nil {
		return nil, fmt.Errorf("list entry payers: %w", err)
	}
	shareRows, err := r.queries.LedgerListEntryShares(ctx, pgtypeUUIDs(ids))
	if err != nil {
		return nil, fmt.Errorf("list entry shares: %w", err)
	}
	payersByEntry := make(map[uuid.UUID][]split.Payer)
	for _, row := range payerRows {
		entryID := uuidFromPgtype(row.ExpenseID)
		payersByEntry[entryID] = append(payersByEntry[entryID], split.Payer{
			PersonID:  split.PersonID(uuidFromPgtype(row.UserID).String()),
			PaidMinor: row.PaidMinor,
		})
	}
	sharesByEntry := make(map[uuid.UUID][]split.Share)
	for _, row := range shareRows {
		entryID := uuidFromPgtype(row.ExpenseID)
		sharesByEntry[entryID] = append(sharesByEntry[entryID], split.Share{
			PersonID:  split.PersonID(uuidFromPgtype(row.UserID).String()),
			OwedMinor: row.OwedMinor,
		})
	}
	entries := make([]domainbalance.Entry, 0, len(headers))
	for _, header := range headers {
		entries = append(entries, domainbalance.Entry{
			ID:       header.id,
			GroupID:  header.groupID,
			Kind:     domainexpense.Kind(header.kind),
			Category: category.ID(header.category),
			Currency: money.Currency(header.currency),
			Date:     header.date,
			Payers:   payersByEntry[header.id],
			Shares:   sharesByEntry[header.id],
		})
	}
	return entries, nil
}
