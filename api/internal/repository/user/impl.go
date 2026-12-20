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

// SetUserAvatar replaces the person's avatar URL and returns the URL it replaced.
func (r *UserRepositoryImpl) SetUserAvatar(ctx context.Context, input domainuser.AvatarUpdate) (string, error) {
	previous, err := r.queries.SetUserAvatar(ctx, sqlc.SetUserAvatarParams{
		ID:        pgtypeUUID(input.UserID),
		AvatarUrl: input.AvatarURL,
		UpdatedAt: pgtypeTimestamptz(input.UpdatedAt),
	})
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return "", fmt.Errorf("set user avatar: %w", domainuser.ErrUserNotFound)
		}

		return "", fmt.Errorf("set user avatar: %w", err)
	}

	return previous, nil
}

// IsAvatarCurrent reports whether a user's current avatar URL is avatarURL.
func (r *UserRepositoryImpl) IsAvatarCurrent(ctx context.Context, avatarURL string) (bool, error) {
	current, err := r.queries.AvatarIsCurrent(ctx, avatarURL)
	if err != nil {
		return false, fmt.Errorf("check current avatar: %w", err)
	}

	return current, nil
}

// CompleteOnboarding records when the person finished the first-run flow.
func (r *UserRepositoryImpl) CompleteOnboarding(ctx context.Context, input domainuser.User) (domainuser.User, error) {
	row, err := r.queries.CompleteOnboarding(ctx, sqlc.CompleteOnboardingParams{
		ID:          pgtypeUUID(input.ID),
		OnboardedAt: pgtypeTimestamptz(input.OnboardedAt),
	})
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return domainuser.User{}, fmt.Errorf("complete onboarding: %w", domainuser.ErrUserNotFound)
		}

		return domainuser.User{}, fmt.Errorf("complete onboarding: %w", err)
	}

	return toDomainUser(row.ID, row.Email, row.HasIdentity, row.Name, row.AvatarUrl, row.DefaultCurrency, row.CreatedByUserID, row.CreatedAt, row.UpdatedAt, row.OnboardedAt, row.DeletedAt), nil
}
