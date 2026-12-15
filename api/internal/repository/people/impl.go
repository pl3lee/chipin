package people

import (
	"context"
	"errors"
	"fmt"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgtype"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	repositorydb "github.com/pl3lee/chipin/api/internal/repository/db"
	sqlc "github.com/pl3lee/chipin/api/internal/repository/db/sqlc"
)

const searchPeopleLimit = 20

type PeopleRepositoryImpl struct {
	queries    *sqlc.Queries
	transactor repositorydb.Transactor
}

func NewPeopleRepository(queries *sqlc.Queries, transactor repositorydb.Transactor) *PeopleRepositoryImpl {
	return &PeopleRepositoryImpl{queries: queries, transactor: transactor}
}

func (r *PeopleRepositoryImpl) ListFriends(ctx context.Context, userID uuid.UUID) ([]domainuser.User, error) {
	rows, err := r.queries.ListFriends(ctx, pgtypeUUID(userID))
	if err != nil {
		return nil, fmt.Errorf("list friends: %w", err)
	}

	friends := make([]domainuser.User, 0, len(rows))
	for _, row := range rows {
		friends = append(friends, toDomainPerson(row.ID, row.Email, row.HasIdentity, row.Name, row.AvatarUrl, row.DefaultCurrency, row.CreatedByUserID, row.CreatedAt, row.UpdatedAt, row.DeletedAt))
	}

	return friends, nil
}

func (r *PeopleRepositoryImpl) SearchPeople(ctx context.Context, userID uuid.UUID, query string) ([]domainuser.User, error) {
	rows, err := r.queries.SearchPeople(ctx, sqlc.SearchPeopleParams{
		UserID:   pgtypeUUID(userID),
		Query:    query,
		RowLimit: pgtype.Int4{Int32: searchPeopleLimit, Valid: true},
	})
	if err != nil {
		return nil, fmt.Errorf("search people: %w", err)
	}

	return searchPeopleToDomain(rows), nil
}

func (r *PeopleRepositoryImpl) ListKnownPeople(ctx context.Context, userID uuid.UUID) ([]domainuser.User, error) {
	rows, err := r.queries.SearchPeople(ctx, sqlc.SearchPeopleParams{
		UserID: pgtypeUUID(userID),
		Query:  "",
	})
	if err != nil {
		return nil, fmt.Errorf("list known people: %w", err)
	}

	return searchPeopleToDomain(rows), nil
}

func searchPeopleToDomain(rows []sqlc.SearchPeopleRow) []domainuser.User {
	people := make([]domainuser.User, 0, len(rows))
	for _, row := range rows {
		people = append(people, toDomainPerson(row.ID, row.Email, row.HasIdentity, row.Name, row.AvatarUrl, row.DefaultCurrency, row.CreatedByUserID, row.CreatedAt, row.UpdatedAt, row.DeletedAt))
	}

	return people
}

// AddFriend inserts the canonical friendship pair, ignoring one that exists.
func (r *PeopleRepositoryImpl) AddFriend(ctx context.Context, userAID, userBID uuid.UUID) error {
	if err := r.queries.AddFriend(ctx, sqlc.AddFriendParams{
		UserAID: pgtypeUUID(userAID),
		UserBID: pgtypeUUID(userBID),
	}); err != nil {
		return fmt.Errorf("add friend: %w", err)
	}

	return nil
}

// DeleteFriend removes the explicit friendship. Removing a friendship that does
// not exist is a no-op.
func (r *PeopleRepositoryImpl) DeleteFriend(ctx context.Context, userAID, userBID uuid.UUID) error {
	if _, err := r.queries.DeleteFriend(ctx, sqlc.DeleteFriendParams{
		UserAID: pgtypeUUID(userAID),
		UserBID: pgtypeUUID(userBID),
	}); err != nil {
		return fmt.Errorf("delete friend: %w", err)
	}

	return nil
}

func (r *PeopleRepositoryImpl) IsFriend(ctx context.Context, userAID, userBID uuid.UUID) (bool, error) {
	exists, err := r.queries.IsFriend(ctx, sqlc.IsFriendParams{
		UserAID: pgtypeUUID(userAID),
		UserBID: pgtypeUUID(userBID),
	})
	if err != nil {
		return false, fmt.Errorf("is friend: %w", err)
	}

	return exists, nil
}

func (r *PeopleRepositoryImpl) IsKnownPerson(ctx context.Context, userID, personID uuid.UUID) (bool, error) {
	known, err := r.queries.IsKnownPerson(ctx, sqlc.IsKnownPersonParams{
		UserID:   pgtypeUUID(userID),
		PersonID: pgtypeUUID(personID),
	})
	if err != nil {
		return false, fmt.Errorf("is known person: %w", err)
	}

	return known, nil
}

func (r *PeopleRepositoryImpl) CreatePerson(ctx context.Context, person domainuser.User) (domainuser.User, error) {
	return r.CreatePersonTx(ctx, r.queries, person)
}

func (r *PeopleRepositoryImpl) CreatePersonTx(ctx context.Context, queries *sqlc.Queries, person domainuser.User) (domainuser.User, error) {
	row, err := queries.CreateUser(ctx, sqlc.CreateUserParams{
		ID:              pgtypeUUID(person.ID),
		Email:           pgtypeText(person.NormalizedEmail()),
		Name:            person.NormalizedName(),
		AvatarUrl:       person.AvatarURL,
		DefaultCurrency: person.NormalizedDefaultCurrency(),
		CreatedByUserID: pgtypeUUID(person.CreatedByUserID),
		CreatedAt:       pgtypeTimestamptz(person.CreatedAt),
		UpdatedAt:       pgtypeTimestamptz(person.UpdatedAt),
	})
	if err != nil {
		if isUniqueViolation(err) {
			return domainuser.User{}, fmt.Errorf("create person: %w", domainuser.ErrUserAlreadyExists)
		}

		return domainuser.User{}, fmt.Errorf("create person: %w", err)
	}

	return toDomainPerson(row.ID, row.Email, false, row.Name, row.AvatarUrl, row.DefaultCurrency, row.CreatedByUserID, row.CreatedAt, row.UpdatedAt, row.DeletedAt), nil
}

func (r *PeopleRepositoryImpl) FindPersonByEmail(ctx context.Context, email string) (domainuser.User, error) {
	row, err := r.queries.GetUserByEmail(ctx, pgtypeText(email))
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return domainuser.User{}, fmt.Errorf("find person by email: %w", domainuser.ErrUserNotFound)
		}

		return domainuser.User{}, fmt.Errorf("find person by email: %w", err)
	}

	return toDomainPerson(row.ID, row.Email, row.HasIdentity, row.Name, row.AvatarUrl, row.DefaultCurrency, row.CreatedByUserID, row.CreatedAt, row.UpdatedAt, row.DeletedAt), nil
}

func (r *PeopleRepositoryImpl) GetPerson(ctx context.Context, personID uuid.UUID) (domainuser.User, error) {
	row, err := r.queries.GetUserByID(ctx, pgtypeUUID(personID))
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return domainuser.User{}, fmt.Errorf("get person: %w", domainuser.ErrUserNotFound)
		}

		return domainuser.User{}, fmt.Errorf("get person: %w", err)
	}

	return toDomainPerson(row.ID, row.Email, row.HasIdentity, row.Name, row.AvatarUrl, row.DefaultCurrency, row.CreatedByUserID, row.CreatedAt, row.UpdatedAt, row.DeletedAt), nil
}

// UpdatePerson writes the full placeholder profile. Only a placeholder row can
// be updated, so a long-lost placeholder cannot be renamed after signing in.
func (r *PeopleRepositoryImpl) UpdatePerson(ctx context.Context, person domainuser.User) (domainuser.User, error) {
	var updated domainuser.User

	txErr := r.transactor.InTx(ctx, r.queries, func(queries *sqlc.Queries) error {
		if _, err := queries.LockUserForSignIn(ctx, pgtypeUUID(person.ID)); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return fmt.Errorf("update person: %w", domainuser.ErrUserNotFound)
			}

			return fmt.Errorf("lock person: %w", err)
		}

		row, err := queries.UpdatePlaceholder(ctx, sqlc.UpdatePlaceholderParams{
			ID:        pgtypeUUID(person.ID),
			Name:      person.NormalizedName(),
			Email:     pgtypeText(person.NormalizedEmail()),
			UpdatedAt: pgtypeTimestamptz(person.UpdatedAt),
		})
		if err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return fmt.Errorf("update person: %w", domainuser.ErrUserNotFound)
			}
			if isUniqueViolation(err) {
				return fmt.Errorf("update person: %w", domainuser.ErrUserAlreadyExists)
			}

			return fmt.Errorf("update person: %w", err)
		}

		updated = toDomainPerson(row.ID, row.Email, row.HasIdentity, row.Name, row.AvatarUrl, row.DefaultCurrency, row.CreatedByUserID, row.CreatedAt, row.UpdatedAt, row.DeletedAt)
		return nil
	})
	if txErr != nil {
		return domainuser.User{}, txErr
	}

	return updated, nil
}

func isUniqueViolation(err error) bool {
	var pgErr *pgconn.PgError

	return errors.As(err, &pgErr) && pgErr.Code == "23505"
}
