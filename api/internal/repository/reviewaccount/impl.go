// Package reviewaccount owns the App Review person and the reset of the data
// that person made.
package reviewaccount

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	domainidentity "github.com/pl3lee/chipin/api/internal/domain/identity"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	repositorydb "github.com/pl3lee/chipin/api/internal/repository/db"
	sqlc "github.com/pl3lee/chipin/api/internal/repository/db/sqlc"
)

var (
	// ErrEmailOwnedByAnotherPerson refuses to make the review person when
	// someone else already holds the address.
	ErrEmailOwnedByAnotherPerson = errors.New("review account email is owned by another person")

	// ErrPersonNotFound means no live person holds the review identity.
	ErrPersonNotFound = errors.New("review account person not found")
)

type RepositoryImpl struct {
	queries    *sqlc.Queries
	transactor repositorydb.Transactor
}

func NewReviewAccountRepository(queries *sqlc.Queries, transactor repositorydb.Transactor) *RepositoryImpl {
	return &RepositoryImpl{queries: queries, transactor: transactor}
}

var errDryRun = errors.New("review account reset dry run")

type EnsureInput struct {
	Email           string
	Name            string
	DefaultCurrency string
	Now             time.Time
}

// EnsurePerson makes the App Review person and its fixed identity when they are
// missing, and returns the one already there otherwise.
func (r *RepositoryImpl) EnsurePerson(ctx context.Context, input EnsureInput) (domainuser.User, error) {
	var person domainuser.User

	err := r.transactor.InTx(ctx, r.queries, func(queries *sqlc.Queries) error {
		return r.ensurePerson(ctx, queries, input, &person)
	})

	return person, err
}

func (r *RepositoryImpl) ensurePerson(ctx context.Context, queries *sqlc.Queries, input EnsureInput, result *domainuser.User) error {
	// The same lock a sign-in takes, so the row cannot be made twice.
	lockKey := string(domainidentity.ProviderReview) + ":" + domainidentity.ReviewSubject
	if err := queries.LockSignInSubject(ctx, lockKey); err != nil {
		return fmt.Errorf("lock review account: %w", err)
	}

	person, err := r.findPerson(ctx, queries)
	switch {
	case err == nil:
		*result = person

		return nil
	case !errors.Is(err, ErrPersonNotFound):
		return err
	}

	_, err = queries.GetUserByEmail(ctx, pgtypeText(input.Email))
	switch {
	case err == nil:
		return ErrEmailOwnedByAnotherPerson
	case !errors.Is(err, pgx.ErrNoRows):
		return fmt.Errorf("find owner of the review address: %w", err)
	}

	created, err := queries.CreateUser(ctx, sqlc.CreateUserParams{
		ID:              pgtypeUUID(newID()),
		Email:           pgtypeText(input.Email),
		Name:            input.Name,
		DefaultCurrency: input.DefaultCurrency,
		CreatedAt:       pgtypeTimestamptz(input.Now),
		UpdatedAt:       pgtypeTimestamptz(input.Now),
		OnboardedAt:     pgtypeTimestamptz(input.Now),
	})
	if err != nil {
		return fmt.Errorf("create review person: %w", err)
	}

	// The identity records the address but never claims it: the password did not
	// prove the address.
	if _, err := queries.CreateSignInIdentity(ctx, sqlc.CreateSignInIdentityParams{
		ID:        pgtypeUUID(newID()),
		UserID:    created.ID,
		Provider:  string(domainidentity.ProviderReview),
		Subject:   domainidentity.ReviewSubject,
		Email:     pgtypeText(input.Email),
		CreatedAt: pgtypeTimestamptz(input.Now),
		UpdatedAt: pgtypeTimestamptz(input.Now),
	}); err != nil {
		return fmt.Errorf("create review identity: %w", err)
	}

	*result = toDomainUser(created.ID, created.Email, true, created.Name, created.AvatarUrl, created.DefaultCurrency, created.CreatedByUserID, created.CreatedAt, created.UpdatedAt, created.OnboardedAt, created.DeletedAt)

	return nil
}

// FindPerson returns the live person holding the review identity.
func (r *RepositoryImpl) FindPerson(ctx context.Context) (domainuser.User, error) {
	return r.findPerson(ctx, r.queries)
}

func (r *RepositoryImpl) findPerson(ctx context.Context, queries *sqlc.Queries) (domainuser.User, error) {
	person, err := queries.GetReviewPersonBySubject(ctx, sqlc.GetReviewPersonBySubjectParams{
		Provider: string(domainidentity.ProviderReview),
		Subject:  domainidentity.ReviewSubject,
	})
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return domainuser.User{}, ErrPersonNotFound
		}

		return domainuser.User{}, fmt.Errorf("find review person: %w", err)
	}

	return toDomainUser(person.ID, person.Email, person.HasIdentity, person.Name, person.AvatarUrl, person.DefaultCurrency, person.CreatedByUserID, person.CreatedAt, person.UpdatedAt, person.OnboardedAt, person.DeletedAt), nil
}

type ResetInput struct {
	Apply bool
}

type ResetGroup struct {
	ID   uuid.UUID
	Name string
}

type ResetDirectExpense struct {
	ID          uuid.UUID
	Description string
}

type ResetPlan struct {
	Groups             []ResetGroup
	DirectExpenses     []ResetDirectExpense
	DirectConversions  []uuid.UUID
	PlaceholderIDs     []uuid.UUID
	ReceiptPaths       []string
	Activities         int
	APIKeys            int
	AgentRegistrations int
}

// ResetRefusal is the reason a reset deletes nothing: something it would delete
// names another person.
type ResetRefusal struct {
	Groups            []ResetGroup
	DirectExpenses    []ResetDirectExpense
	DirectConversions []uuid.UUID
	Placeholders      []uuid.UUID
}

func (e *ResetRefusal) Error() string {
	sections := make([]string, 0, 4)
	if len(e.Groups) > 0 {
		ids := make([]string, 0, len(e.Groups))
		for _, group := range e.Groups {
			ids = append(ids, group.ID.String())
		}
		sections = append(sections, "groups: ["+strings.Join(ids, ", ")+"]")
	}
	if len(e.DirectExpenses) > 0 {
		ids := make([]string, 0, len(e.DirectExpenses))
		for _, expense := range e.DirectExpenses {
			ids = append(ids, expense.ID.String())
		}
		sections = append(sections, "direct expenses: ["+strings.Join(ids, ", ")+"]")
	}
	if len(e.DirectConversions) > 0 {
		ids := make([]string, 0, len(e.DirectConversions))
		for _, id := range e.DirectConversions {
			ids = append(ids, id.String())
		}
		sections = append(sections, "direct conversions: ["+strings.Join(ids, ", ")+"]")
	}
	if len(e.Placeholders) > 0 {
		ids := make([]string, 0, len(e.Placeholders))
		for _, id := range e.Placeholders {
			ids = append(ids, id.String())
		}
		sections = append(sections, "placeholders with other people: ["+strings.Join(ids, ", ")+"]")
	}

	return "the review account shares data with another person; " + strings.Join(sections, "; ")
}

func (r *RepositoryImpl) Reset(ctx context.Context, input ResetInput) (ResetPlan, error) {
	var plan ResetPlan

	err := r.transactor.InTx(ctx, r.queries, func(queries *sqlc.Queries) error {
		planned, err := r.resetInTx(ctx, queries, input)
		plan = planned
		if err != nil {
			return err
		}
		if !input.Apply {
			return errDryRun
		}

		return nil
	})
	if errors.Is(err, errDryRun) {
		return plan, nil
	}
	if err != nil {
		return ResetPlan{}, err
	}

	return plan, nil
}

func (r *RepositoryImpl) resetInTx(ctx context.Context, queries *sqlc.Queries, input ResetInput) (ResetPlan, error) {
	person, err := r.findPerson(ctx, queries)
	if err != nil {
		return ResetPlan{}, err
	}

	if _, err := queries.LockAccount(ctx, pgtypeUUID(person.ID)); err != nil {
		return ResetPlan{}, fmt.Errorf("lock review person: %w", err)
	}
	lockedGroups, err := queries.LockMemberGroups(ctx, pgtypeUUID(person.ID))
	if err != nil {
		return ResetPlan{}, fmt.Errorf("lock review groups: %w", err)
	}
	if len(lockedGroups) > 0 {
		if _, err := queries.LockGroupPeople(ctx, sqlc.LockGroupPeopleParams{
			UserID:   pgtypeUUID(person.ID),
			GroupIds: lockedGroups,
		}); err != nil {
			return ResetPlan{}, fmt.Errorf("lock review group people: %w", err)
		}
	}
	if _, err := queries.LockCreatedPlaceholders(ctx, pgtypeUUID(person.ID)); err != nil {
		return ResetPlan{}, fmt.Errorf("lock review placeholders: %w", err)
	}
	if _, err := queries.LockDirectExpensesForReset(ctx, pgtypeUUID(person.ID)); err != nil {
		return ResetPlan{}, fmt.Errorf("lock review direct expenses: %w", err)
	}
	if _, err := queries.LockDirectConversionsForReset(ctx, pgtypeUUID(person.ID)); err != nil {
		return ResetPlan{}, fmt.Errorf("lock review direct conversions: %w", err)
	}

	groups, err := queries.ListGroupsForReset(ctx, pgtypeUUID(person.ID))
	if err != nil {
		return ResetPlan{}, fmt.Errorf("list review groups: %w", err)
	}
	expenses, err := queries.ListDirectExpensesForReset(ctx, pgtypeUUID(person.ID))
	if err != nil {
		return ResetPlan{}, fmt.Errorf("list review direct expenses: %w", err)
	}
	conversions, err := queries.ListDirectConversionsForReset(ctx, pgtypeUUID(person.ID))
	if err != nil {
		return ResetPlan{}, fmt.Errorf("list review direct conversions: %w", err)
	}

	var plan ResetPlan
	refusal := &ResetRefusal{}
	for _, group := range groups {
		entry := ResetGroup{ID: uuidFromPgtype(group.ID), Name: group.Name}
		if group.Resettable {
			plan.Groups = append(plan.Groups, entry)
			continue
		}
		refusal.Groups = append(refusal.Groups, entry)
	}
	for _, expense := range expenses {
		entry := ResetDirectExpense{ID: uuidFromPgtype(expense.ID), Description: expense.Description}
		if expense.OwnPlaceholdersOnly {
			plan.DirectExpenses = append(plan.DirectExpenses, entry)
			continue
		}
		refusal.DirectExpenses = append(refusal.DirectExpenses, entry)
	}
	for _, conversion := range conversions {
		id := uuidFromPgtype(conversion.ID)
		if conversion.OwnPlaceholdersOnly {
			plan.DirectConversions = append(plan.DirectConversions, id)
			continue
		}
		refusal.DirectConversions = append(refusal.DirectConversions, id)
	}
	if len(refusal.Groups) > 0 || len(refusal.DirectExpenses) > 0 || len(refusal.DirectConversions) > 0 {
		return ResetPlan{}, refusal
	}

	groupIDs := pgtypeUUIDs(resetGroupIDs(plan.Groups))
	expenseIDs := pgtypeUUIDs(resetExpenseIDs(plan.DirectExpenses))
	conversionIDs := pgtypeUUIDs(plan.DirectConversions)

	placeholders, err := queries.ListResettablePlaceholders(ctx, sqlc.ListResettablePlaceholdersParams{
		UserID:        pgtypeUUID(person.ID),
		GroupIds:      groupIDs,
		ExpenseIds:    expenseIDs,
		ConversionIds: conversionIDs,
	})
	if err != nil {
		return ResetPlan{}, fmt.Errorf("list review placeholders: %w", err)
	}
	plan.PlaceholderIDs = uuidIDs(placeholders)

	if len(plan.PlaceholderIDs) > 0 {
		outsiders, err := queries.ListPlaceholdersWithOutsiderRows(ctx, sqlc.ListPlaceholdersWithOutsiderRowsParams{
			UserID:         pgtypeUUID(person.ID),
			PlaceholderIds: pgtypeUUIDs(plan.PlaceholderIDs),
			ConversionIds:  conversionIDs,
		})
		if err != nil {
			return ResetPlan{}, fmt.Errorf("check review placeholder friendships: %w", err)
		}
		if len(outsiders) > 0 {
			refusal.Placeholders = uuidIDs(outsiders)
			return ResetPlan{}, refusal
		}
	}

	receipts, err := queries.ListReceiptPathsForReset(ctx, sqlc.ListReceiptPathsForResetParams{
		GroupIds:      groupIDs,
		ExpenseIds:    expenseIDs,
		ConversionIds: conversionIDs,
	})
	if err != nil {
		return ResetPlan{}, fmt.Errorf("list review receipts: %w", err)
	}
	for _, path := range receipts {
		if path.String != "" {
			plan.ReceiptPaths = append(plan.ReceiptPaths, path.String)
		}
	}

	if err := deletePlanned(ctx, queries, person.ID, &plan); err != nil {
		return ResetPlan{}, err
	}

	return plan, nil
}

// deletePlanned deletes what the plan lists and rolls back when a row it decided
// to delete no longer matches.
func deletePlanned(ctx context.Context, queries *sqlc.Queries, personID uuid.UUID, plan *ResetPlan) error {
	if len(plan.Groups) > 0 {
		deleted, err := queries.DeleteGroupsForReset(ctx, sqlc.DeleteGroupsForResetParams{
			GroupIds: pgtypeUUIDs(resetGroupIDs(plan.Groups)),
			UserID:   pgtypeUUID(personID),
		})
		if err != nil {
			return fmt.Errorf("delete review groups: %w", err)
		}
		if len(deleted) != len(plan.Groups) {
			return fmt.Errorf("delete review groups: planned %d, deleted %d; nothing was deleted", len(plan.Groups), len(deleted))
		}
	}
	if len(plan.DirectExpenses) > 0 {
		deleted, err := queries.DeleteDirectExpensesForReset(ctx, sqlc.DeleteDirectExpensesForResetParams{
			ExpenseIds: pgtypeUUIDs(resetExpenseIDs(plan.DirectExpenses)),
			UserID:     pgtypeUUID(personID),
		})
		if err != nil {
			return fmt.Errorf("delete review direct expenses: %w", err)
		}
		if len(deleted) != len(plan.DirectExpenses) {
			return fmt.Errorf("delete review direct expenses: planned %d, deleted %d; nothing was deleted", len(plan.DirectExpenses), len(deleted))
		}
	}
	if len(plan.DirectConversions) > 0 {
		deleted, err := queries.DeleteDirectConversionsForReset(ctx, sqlc.DeleteDirectConversionsForResetParams{
			ConversionIds: pgtypeUUIDs(plan.DirectConversions),
			UserID:        pgtypeUUID(personID),
		})
		if err != nil {
			return fmt.Errorf("delete review direct conversions: %w", err)
		}
		if len(deleted) != len(plan.DirectConversions) {
			return fmt.Errorf("delete review direct conversions: planned %d, deleted %d; nothing was deleted", len(plan.DirectConversions), len(deleted))
		}
	}
	apiKeys, err := queries.DeleteAPIKeysForPerson(ctx, pgtypeUUID(personID))
	if err != nil {
		return fmt.Errorf("delete review api keys: %w", err)
	}
	plan.APIKeys = len(apiKeys)

	registrations, err := queries.DeleteAgentRegistrationsForPerson(ctx, pgtypeUUID(personID))
	if err != nil {
		return fmt.Errorf("delete review agent registrations: %w", err)
	}
	plan.AgentRegistrations = len(registrations)

	if len(plan.PlaceholderIDs) > 0 {
		deletedActivities, err := queries.DeleteActivitiesForPeople(ctx, pgtypeUUIDs(plan.PlaceholderIDs))
		if err != nil {
			return fmt.Errorf("delete review activities: %w", err)
		}
		plan.Activities = len(deletedActivities)

		deleted, err := queries.DeletePlaceholdersForReset(ctx, sqlc.DeletePlaceholdersForResetParams{
			PlaceholderIds: pgtypeUUIDs(plan.PlaceholderIDs),
			UserID:         pgtypeUUID(personID),
		})
		if err != nil {
			return fmt.Errorf("delete review placeholders: %w", err)
		}
		if len(deleted) != len(plan.PlaceholderIDs) {
			return fmt.Errorf("delete review placeholders: planned %d, deleted %d; nothing was deleted", len(plan.PlaceholderIDs), len(deleted))
		}
	}

	remaining, err := queries.ListRemainingReferences(ctx, pgtypeUUID(personID))
	if err != nil {
		return fmt.Errorf("list remaining review data: %w", err)
	}
	if len(remaining) > 0 {
		left := make([]string, 0, len(remaining))
		for _, row := range remaining {
			left = append(left, fmt.Sprintf("%s=%d", row.Kind, row.Total))
		}

		return fmt.Errorf("the reset would leave data behind (%s); nothing was deleted", strings.Join(left, ", "))
	}

	return nil
}

func resetGroupIDs(groups []ResetGroup) []uuid.UUID {
	ids := make([]uuid.UUID, 0, len(groups))
	for _, group := range groups {
		ids = append(ids, group.ID)
	}

	return ids
}

func resetExpenseIDs(expenses []ResetDirectExpense) []uuid.UUID {
	ids := make([]uuid.UUID, 0, len(expenses))
	for _, expense := range expenses {
		ids = append(ids, expense.ID)
	}

	return ids
}

func newID() uuid.UUID {
	id, err := uuid.NewV7()
	if err != nil {
		panic(err)
	}

	return id
}
