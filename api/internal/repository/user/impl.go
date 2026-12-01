package user

import (
	"context"
	"errors"
	"fmt"
	"strings"

	"github.com/jackc/pgx/v5"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	sqlc "github.com/pl3lee/chipin/api/internal/repository/db/sqlc"
)

type UserRepositoryImpl struct {
	queries *sqlc.Queries
}

func NewUserRepository(queries *sqlc.Queries) *UserRepositoryImpl {
	return &UserRepositoryImpl{queries: queries}
}

func (r *UserRepositoryImpl) GetUserByEmail(ctx context.Context, input domainuser.User) (domainuser.User, error) {
	row, err := r.queries.GetUserByEmail(ctx, pgtypeText(input.NormalizedEmail()))
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return domainuser.User{}, fmt.Errorf("get user by email: %w", domainuser.ErrUserNotFound)
		}

		return domainuser.User{}, fmt.Errorf("get user by email: %w", err)
	}

	return toDomainUser(row.ID, row.Email, row.HasIdentity, row.Name, row.AvatarUrl, row.DefaultCurrency, row.CreatedByUserID, row.CreatedAt, row.UpdatedAt, row.OnboardedAt, row.DeletedAt), nil
}

func (r *UserRepositoryImpl) GetUserByID(ctx context.Context, input domainuser.User) (domainuser.User, error) {
	row, err := r.queries.GetUserByID(ctx, pgtypeUUID(input.ID))
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return domainuser.User{}, fmt.Errorf("get user by id: %w", domainuser.ErrUserNotFound)
		}

		return domainuser.User{}, fmt.Errorf("get user by id: %w", err)
	}

	return toDomainUser(row.ID, row.Email, row.HasIdentity, row.Name, row.AvatarUrl, row.DefaultCurrency, row.CreatedByUserID, row.CreatedAt, row.UpdatedAt, row.OnboardedAt, row.DeletedAt), nil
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

	return toDomainUser(row.ID, row.Email, row.HasIdentity, row.Name, row.AvatarUrl, row.DefaultCurrency, row.CreatedByUserID, row.CreatedAt, row.UpdatedAt, row.OnboardedAt, row.DeletedAt), nil
}

// ResetOnboarding puts a person back at the start of the first-run flow. Only
// the test sign-in calls it.
func (r *UserRepositoryImpl) ResetOnboarding(ctx context.Context, input domainuser.User) error {
	if err := r.queries.ResetOnboarding(ctx, pgtypeUUID(input.ID)); err != nil {
		return fmt.Errorf("reset onboarding: %w", err)
	}

	return nil
}

// CompleteOnboarding records when the person finished the first-run flow. The
// first write wins: a second call leaves the stored timestamp alone.
func (r *UserRepositoryImpl) CompleteOnboarding(ctx context.Context, input domainuser.User) (domainuser.User, error) {
	row, err := r.queries.CompleteOnboarding(ctx, sqlc.CompleteOnboardingParams{
		ID:          pgtypeUUID(input.ID),
		OnboardedAt: pgtypeTimestamptz(input.UpdatedAt),
	})
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return domainuser.User{}, fmt.Errorf("complete onboarding: %w", domainuser.ErrUserNotFound)
		}

		return domainuser.User{}, fmt.Errorf("complete onboarding: %w", err)
	}

	return toDomainUser(row.ID, row.Email, row.HasIdentity, row.Name, row.AvatarUrl, row.DefaultCurrency, row.CreatedByUserID, row.CreatedAt, row.UpdatedAt, row.OnboardedAt, row.DeletedAt), nil
}
