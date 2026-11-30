package user

import (
	"context"
	"errors"
	"fmt"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	repositorydb "github.com/pl3lee/chipin/api/internal/repository/db"
	sqlc "github.com/pl3lee/chipin/api/internal/repository/db/sqlc"
)

type UserRepositoryImpl struct {
	queries    *sqlc.Queries
	transactor repositorydb.Transactor
}

func NewUserRepository(queries *sqlc.Queries, transactor repositorydb.Transactor) *UserRepositoryImpl {
	return &UserRepositoryImpl{queries: queries, transactor: transactor}
}

// ResolveGoogleAccount turns a Google identity into the person who owns it:
// the user already linked to that subject, else the placeholder with that email
// (claimed in place, so its id and ledger survive), else a new member. An email
// that already belongs to a member is never handed over: the new member is
// created without one.
func (r *UserRepositoryImpl) ResolveGoogleAccount(ctx context.Context, input domainuser.User) (domainuser.User, error) {
	googleSubject := input.NormalizedGoogleSubject()
	email := input.NormalizedEmail()

	var resolved domainuser.User

	txErr := r.transactor.InTx(ctx, r.queries, func(queries *sqlc.Queries) error {
		if err := queries.LockGoogleAccount(ctx, googleSubject); err != nil {
			return err
		}

		existing, findErr := queries.GetUserByGoogleSubject(ctx, pgtypeText(googleSubject))
		if findErr == nil {
			resolved = toDomainUser(existing.ID, existing.Email, existing.GoogleSubject, existing.Name, existing.AvatarUrl, existing.DefaultCurrency, existing.CreatedByUserID, existing.CreatedAt, existing.UpdatedAt, existing.DeletedAt)
			return nil
		}
		if !errors.Is(findErr, pgx.ErrNoRows) {
			return findErr
		}

		if email != "" {
			claimed, claimErr := queries.ClaimPlaceholder(ctx, sqlc.ClaimPlaceholderParams{
				Email:         pgtypeText(email),
				GoogleSubject: pgtypeText(googleSubject),
				Name:          input.NormalizedName(),
				AvatarUrl:     input.AvatarURL,
				UpdatedAt:     pgtypeTimestamptz(input.UpdatedAt),
			})
			if claimErr == nil {
				resolved = toDomainUser(claimed.ID, claimed.Email, claimed.GoogleSubject, claimed.Name, claimed.AvatarUrl, claimed.DefaultCurrency, claimed.CreatedByUserID, claimed.CreatedAt, claimed.UpdatedAt, claimed.DeletedAt)
				return nil
			}
			if !errors.Is(claimErr, pgx.ErrNoRows) {
				return claimErr
			}
			owner, ownerErr := queries.GetUserByEmail(ctx, pgtypeText(email))
			if ownerErr != nil && !errors.Is(ownerErr, pgx.ErrNoRows) {
				return ownerErr
			}
			if ownerErr == nil && owner.GoogleSubject.Valid {
				email = ""
			}
		}

		created, createErr := queries.CreateUser(ctx, sqlc.CreateUserParams{
			ID:              pgtypeUUID(input.ID),
			GoogleSubject:   pgtypeText(googleSubject),
			Email:           pgtypeText(email),
			Name:            input.NormalizedName(),
			AvatarUrl:       input.AvatarURL,
			DefaultCurrency: input.NormalizedDefaultCurrency(),
			CreatedByUserID: pgtypeUUID(input.CreatedByUserID),
			CreatedAt:       pgtypeTimestamptz(input.CreatedAt),
			UpdatedAt:       pgtypeTimestamptz(input.UpdatedAt),
		})
		if createErr != nil {
			return createErr
		}

		resolved = toDomainUser(created.ID, created.Email, created.GoogleSubject, created.Name, created.AvatarUrl, created.DefaultCurrency, created.CreatedByUserID, created.CreatedAt, created.UpdatedAt, created.DeletedAt)
		return nil
	})
	if txErr != nil {
		if isUniqueViolation(txErr) {
			existing, findErr := r.queries.GetUserByGoogleSubject(ctx, pgtypeText(googleSubject))
			if findErr == nil {
				return toDomainUser(existing.ID, existing.Email, existing.GoogleSubject, existing.Name, existing.AvatarUrl, existing.DefaultCurrency, existing.CreatedByUserID, existing.CreatedAt, existing.UpdatedAt, existing.DeletedAt), nil
			}
		}

		return domainuser.User{}, fmt.Errorf("resolve google account: %w", txErr)
	}

	return resolved, nil
}

func (r *UserRepositoryImpl) GetUserByEmail(ctx context.Context, input domainuser.User) (domainuser.User, error) {
	row, err := r.queries.GetUserByEmail(ctx, pgtypeText(input.NormalizedEmail()))
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return domainuser.User{}, fmt.Errorf("get user by email: %w", domainuser.ErrUserNotFound)
		}

		return domainuser.User{}, fmt.Errorf("get user by email: %w", err)
	}

	return toDomainUser(row.ID, row.Email, row.GoogleSubject, row.Name, row.AvatarUrl, row.DefaultCurrency, row.CreatedByUserID, row.CreatedAt, row.UpdatedAt, row.DeletedAt), nil
}

func (r *UserRepositoryImpl) GetUserByGoogleSubject(ctx context.Context, input domainuser.User) (domainuser.User, error) {
	row, err := r.queries.GetUserByGoogleSubject(ctx, pgtypeText(input.NormalizedGoogleSubject()))
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return domainuser.User{}, fmt.Errorf("get user by google subject: %w", domainuser.ErrUserNotFound)
		}

		return domainuser.User{}, fmt.Errorf("get user by google subject: %w", err)
	}

	return toDomainUser(row.ID, row.Email, row.GoogleSubject, row.Name, row.AvatarUrl, row.DefaultCurrency, row.CreatedByUserID, row.CreatedAt, row.UpdatedAt, row.DeletedAt), nil
}

func (r *UserRepositoryImpl) GetUserByID(ctx context.Context, input domainuser.User) (domainuser.User, error) {
	row, err := r.queries.GetUserByID(ctx, pgtypeUUID(input.ID))
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return domainuser.User{}, fmt.Errorf("get user by id: %w", domainuser.ErrUserNotFound)
		}

		return domainuser.User{}, fmt.Errorf("get user by id: %w", err)
	}

	return toDomainUser(row.ID, row.Email, row.GoogleSubject, row.Name, row.AvatarUrl, row.DefaultCurrency, row.CreatedByUserID, row.CreatedAt, row.UpdatedAt, row.DeletedAt), nil
}

// UpdateUser patches the profile fields the person owns. An empty domain field
// is left unchanged, which is how PATCH /v1/me sends a partial update.
func (r *UserRepositoryImpl) UpdateUser(ctx context.Context, input domainuser.User) (domainuser.User, error) {
	row, err := r.queries.UpdateUserProfile(ctx, sqlc.UpdateUserProfileParams{
		ID:              pgtypeUUID(input.ID),
		UpdatedAt:       pgtypeTimestamptz(input.UpdatedAt),
		Name:            pgtypeText(input.NormalizedName()),
		DefaultCurrency: pgtypeText(strings.TrimSpace(input.DefaultCurrency)),
	})
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return domainuser.User{}, fmt.Errorf("update user: %w", domainuser.ErrUserNotFound)
		}

		return domainuser.User{}, fmt.Errorf("update user: %w", err)
	}

	return toDomainUser(row.ID, row.Email, row.GoogleSubject, row.Name, row.AvatarUrl, row.DefaultCurrency, row.CreatedByUserID, row.CreatedAt, row.UpdatedAt, row.DeletedAt), nil
}

func isUniqueViolation(err error) bool {
	var pgErr *pgconn.PgError
	return errors.As(err, &pgErr) && pgErr.Code == "23505"
}
