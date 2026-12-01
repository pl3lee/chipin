// Package reviewaccount owns the one person a server started with the App
// Review settings lets in with a password: it makes the person and the identity
// the admin command names, and it resets the data that person made.
package reviewaccount

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
	domainidentity "github.com/pl3lee/chipin/api/internal/domain/identity"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	sqlc "github.com/pl3lee/chipin/api/internal/repository/db/sqlc"
)

var (
	// ErrEmailOwnedByAnotherPerson refuses to make the review person when
	// someone else already holds the address: a review account is never made by
	// taking over a person, and a sign-in is refused for the same reason.
	ErrEmailOwnedByAnotherPerson = errors.New("review account email is owned by another person")

	// ErrPersonNotFound means no live person holds the review identity, so
	// there is nothing to reset and no session to issue.
	ErrPersonNotFound = errors.New("review account person not found")
)

type RepositoryImpl struct {
	pool    *pgxpool.Pool
	queries *sqlc.Queries
}

func NewReviewAccountRepository(pool *pgxpool.Pool) *RepositoryImpl {
	return &RepositoryImpl{pool: pool, queries: sqlc.New(pool)}
}

type EnsureInput struct {
	Email           string
	Name            string
	DefaultCurrency string
	Now             time.Time
}

// EnsurePerson makes the App Review person and its fixed identity when the
// server has neither, and returns the one already there otherwise. It never
// claims, links or takes over a person by email: another person holding the
// address is an error the command reports.
func (r *RepositoryImpl) EnsurePerson(ctx context.Context, input EnsureInput) (domainuser.User, error) {
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return domainuser.User{}, fmt.Errorf("begin review account seed: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	queries := r.queries.WithTx(tx)

	// The same lock a sign-in takes, so a person signing in and the command
	// making the person cannot both create one.
	lockKey := string(domainidentity.ProviderReview) + ":" + domainidentity.ReviewSubject
	if err := queries.LockSignInSubject(ctx, lockKey); err != nil {
		return domainuser.User{}, fmt.Errorf("lock review account: %w", err)
	}

	person, err := r.findPerson(ctx, queries)
	switch {
	case err == nil:
		if err := tx.Commit(ctx); err != nil {
			return domainuser.User{}, fmt.Errorf("commit review account seed: %w", err)
		}
		return person, nil
	case !errors.Is(err, ErrPersonNotFound):
		return domainuser.User{}, err
	}

	_, err = queries.GetUserByEmail(ctx, pgtypeText(input.Email))
	switch {
	case err == nil:
		return domainuser.User{}, ErrEmailOwnedByAnotherPerson
	case !errors.Is(err, pgx.ErrNoRows):
		return domainuser.User{}, fmt.Errorf("find owner of the review address: %w", err)
	}

	created, err := queries.CreateUser(ctx, sqlc.CreateUserParams{
		ID:              pgtypeUUID(newID()),
		Email:           pgtypeText(input.Email),
		Name:            input.Name,
		DefaultCurrency: input.DefaultCurrency,
		CreatedAt:       pgtypeTimestamptz(input.Now),
		UpdatedAt:       pgtypeTimestamptz(input.Now),
	})
	if err != nil {
		return domainuser.User{}, fmt.Errorf("create review person: %w", err)
	}

	// The identity records the address it was made for but never claims it: the
	// password did not prove the address, and no provider sign-in may use it to
	// link to or claim this person.
	if _, err := queries.CreateSignInIdentity(ctx, sqlc.CreateSignInIdentityParams{
		ID:        pgtypeUUID(newID()),
		UserID:    created.ID,
		Provider:  string(domainidentity.ProviderReview),
		Subject:   domainidentity.ReviewSubject,
		Email:     pgtypeText(input.Email),
		CreatedAt: pgtypeTimestamptz(input.Now),
		UpdatedAt: pgtypeTimestamptz(input.Now),
	}); err != nil {
		return domainuser.User{}, fmt.Errorf("create review identity: %w", err)
	}

	if err := tx.Commit(ctx); err != nil {
		return domainuser.User{}, fmt.Errorf("commit review account seed: %w", err)
	}

	return toDomainUser(created.ID, created.Email, true, created.Name, created.AvatarUrl, created.DefaultCurrency, created.CreatedByUserID, created.CreatedAt, created.UpdatedAt, created.DeletedAt), nil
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

	return toDomainUser(person.ID, person.Email, person.HasIdentity, person.Name, person.AvatarUrl, person.DefaultCurrency, person.CreatedByUserID, person.CreatedAt, person.UpdatedAt, person.DeletedAt), nil
}

type ResetInput struct {
	// Apply deletes; a plan without Apply is rolled back, so a dry run reads the
	// same rows a real reset would.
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

// ResetPlan is what one reset deletes, computed inside the transaction that
// would delete it.
type ResetPlan struct {
	Groups         []ResetGroup
	DirectExpenses []ResetDirectExpense
	PlaceholderIDs []uuid.UUID
}

// ResetRefusal is the reason a reset deletes nothing: the review person shares
// a group or a direct expense with another person who has a sign-in identity.
type ResetRefusal struct {
	Groups         []ResetGroup
	DirectExpenses []ResetDirectExpense
}

func (e *ResetRefusal) Error() string {
	groups := make([]string, 0, len(e.Groups))
	for _, group := range e.Groups {
		groups = append(groups, group.ID.String())
	}
	expenses := make([]string, 0, len(e.DirectExpenses))
	for _, expense := range e.DirectExpenses {
		expenses = append(expenses, expense.ID.String())
	}

	return fmt.Sprintf(
		"the review account shares data with another person; groups: [%s]; direct expenses: [%s]",
		strings.Join(groups, ", "),
		strings.Join(expenses, ", "),
	)
}

// Reset deletes the review person's own groups, direct expenses and the
// placeholders they made that nothing else names. It runs in one transaction
// and touches only the person the review identity names: a group or a direct
// expense shared with anyone who signed in refuses the whole reset, and the
// transaction rolls back.
func (r *RepositoryImpl) Reset(ctx context.Context, input ResetInput) (ResetPlan, error) {
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return ResetPlan{}, fmt.Errorf("begin review reset: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	queries := r.queries.WithTx(tx)

	person, err := r.findPerson(ctx, queries)
	if err != nil {
		return ResetPlan{}, err
	}

	// The account deletion takes these locks in this order before it decides
	// what is private; a reset takes them too, so a member joining or a
	// placeholder signing in waits and the delete sees one state.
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

	memberships, err := queries.ListMembershipGroups(ctx, pgtypeUUID(person.ID))
	if err != nil {
		return ResetPlan{}, fmt.Errorf("list review groups: %w", err)
	}
	privateIDs, err := queries.ListPrivateGroupIDs(ctx, pgtypeUUID(person.ID))
	if err != nil {
		return ResetPlan{}, fmt.Errorf("list review private groups: %w", err)
	}
	directExpenses, err := queries.ListDirectExpensesForReset(ctx, pgtypeUUID(person.ID))
	if err != nil {
		return ResetPlan{}, fmt.Errorf("list review direct expenses: %w", err)
	}

	private := make(map[uuid.UUID]struct{}, len(privateIDs))
	for _, id := range privateIDs {
		private[uuidFromPgtype(id)] = struct{}{}
	}

	var plan ResetPlan
	refusal := &ResetRefusal{}
	for _, group := range memberships {
		entry := ResetGroup{ID: uuidFromPgtype(group.ID), Name: group.Name}
		if _, ok := private[entry.ID]; ok {
			plan.Groups = append(plan.Groups, entry)
			continue
		}
		refusal.Groups = append(refusal.Groups, entry)
	}
	for _, expense := range directExpenses {
		entry := ResetDirectExpense{ID: uuidFromPgtype(expense.ID), Description: expense.Description}
		if expense.OwnPlaceholdersOnly {
			plan.DirectExpenses = append(plan.DirectExpenses, entry)
			continue
		}
		refusal.DirectExpenses = append(refusal.DirectExpenses, entry)
	}
	if len(refusal.Groups) > 0 || len(refusal.DirectExpenses) > 0 {
		return ResetPlan{}, refusal
	}

	if len(plan.Groups) > 0 {
		groupIDs := make([]pgtype.UUID, 0, len(plan.Groups))
		for _, group := range plan.Groups {
			groupIDs = append(groupIDs, pgtypeUUID(group.ID))
		}
		if err := queries.DeleteGroups(ctx, groupIDs); err != nil {
			return ResetPlan{}, fmt.Errorf("delete review groups: %w", err)
		}
	}
	if len(plan.DirectExpenses) > 0 {
		expenseIDs := make([]pgtype.UUID, 0, len(plan.DirectExpenses))
		for _, expense := range plan.DirectExpenses {
			expenseIDs = append(expenseIDs, pgtypeUUID(expense.ID))
		}
		if err := queries.DeleteDirectExpenses(ctx, expenseIDs); err != nil {
			return ResetPlan{}, fmt.Errorf("delete review direct expenses: %w", err)
		}
	}

	placeholderIDs, err := queries.ListResettablePlaceholders(ctx, pgtypeUUID(person.ID))
	if err != nil {
		return ResetPlan{}, fmt.Errorf("list review placeholders: %w", err)
	}
	if len(placeholderIDs) > 0 {
		plan.PlaceholderIDs = make([]uuid.UUID, 0, len(placeholderIDs))
		for _, id := range placeholderIDs {
			plan.PlaceholderIDs = append(plan.PlaceholderIDs, uuidFromPgtype(id))
		}
		if err := queries.DeleteUsers(ctx, placeholderIDs); err != nil {
			return ResetPlan{}, fmt.Errorf("delete review placeholders: %w", err)
		}
	}

	if !input.Apply {
		return plan, nil
	}

	if err := tx.Commit(ctx); err != nil {
		return ResetPlan{}, fmt.Errorf("commit review reset: %w", err)
	}

	return plan, nil
}

func newID() uuid.UUID {
	id, err := uuid.NewV7()
	if err != nil {
		panic(err)
	}

	return id
}
