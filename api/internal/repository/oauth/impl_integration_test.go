//go:build integration
// +build integration

package oauth_test

import (
	"context"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgtype"
	domainoauth "github.com/pl3lee/chipin/api/internal/domain/oauth"
	repositorydb "github.com/pl3lee/chipin/api/internal/repository/db"
	sqlc "github.com/pl3lee/chipin/api/internal/repository/db/sqlc"
	oauthrepo "github.com/pl3lee/chipin/api/internal/repository/oauth"
	testpostgres "github.com/pl3lee/chipin/api/internal/testutil/postgres"
	"github.com/stretchr/testify/require"
)

// A rotation and the pair it issues are one write. A failing insert must roll
// the rotation back, or the client is left with no pair and its retry revokes
// the grant.
func TestRotateRefreshTokenLeavesTheTokenUsableWhenTheInsertFails(t *testing.T) {
	t.Parallel()

	ctx := context.Background()
	pool := testpostgres.NewPool(t)
	queries := sqlc.New(pool)
	repository := oauthrepo.NewOAuthRepository(queries, repositorydb.NewPgxTransactor(pool))
	now := time.Now().UTC()

	userID := createUser(t, queries, now)
	client, err := repository.UpsertClient(ctx, domainoauth.Client{
		ID:           domainoauth.ClientIDPrefix + "transaction",
		Kind:         domainoauth.ClientKindRegistered,
		Name:         "Claude Code",
		RedirectURIs: []string{"https://claude.ai/callback"},
		GrantTypes:   domainoauth.DefaultGrantTypes,
		IssuedAt:     now,
	})
	require.NoError(t, err)
	grant, err := repository.CreateGrant(ctx, domainoauth.Grant{
		ID:        newID(),
		UserID:    userID,
		ClientID:  client.ID,
		Scopes:    domainoauth.NewScopeSet(domainoauth.ScopeRead),
		CreatedAt: now,
	})
	require.NoError(t, err)

	current, err := repository.CreateRefreshToken(ctx, domainoauth.RefreshToken{
		ID:        newID(),
		GrantID:   grant.ID,
		TokenHash: "old-refresh",
		CreatedAt: now,
		ExpiresAt: now.Add(time.Hour),
	})
	require.NoError(t, err)

	// An access token row that already exists makes the insert after the
	// rotation fail.
	takenID := newID()
	_, err = repository.CreateAccessToken(ctx, domainoauth.AccessToken{
		ID:        takenID,
		GrantID:   grant.ID,
		TokenHash: "taken-access",
		CreatedAt: now,
		ExpiresAt: now.Add(time.Hour),
	})
	require.NoError(t, err)

	rotatedAt := now
	err = repository.RotateRefreshToken(ctx, domainoauth.RotateRefreshTokenInput{
		Current: domainoauth.RefreshToken{ID: current.ID, RotatedAt: &rotatedAt},
		Issue: domainoauth.TokenIssue{
			Access: domainoauth.AccessToken{
				ID:        takenID,
				GrantID:   grant.ID,
				TokenHash: "new-access",
				CreatedAt: now,
				ExpiresAt: now.Add(time.Hour),
			},
			Refresh: domainoauth.RefreshToken{
				ID:        newID(),
				GrantID:   grant.ID,
				TokenHash: "new-refresh",
				CreatedAt: now,
				ExpiresAt: now.Add(time.Hour),
			},
		},
	})
	require.Error(t, err)

	stored, err := repository.GetRefreshTokenByHash(ctx, "old-refresh")
	require.NoError(t, err)
	require.Nil(t, stored.RotatedAt, "the failed insert must not leave the presented token rotated")

	// The old token still works: a retry rotates it and issues its pair.
	require.NoError(t, repository.RotateRefreshToken(ctx, domainoauth.RotateRefreshTokenInput{
		Current: domainoauth.RefreshToken{ID: current.ID, RotatedAt: &rotatedAt},
		Issue: domainoauth.TokenIssue{
			Access: domainoauth.AccessToken{
				ID:        newID(),
				GrantID:   grant.ID,
				TokenHash: "retry-access",
				CreatedAt: now,
				ExpiresAt: now.Add(time.Hour),
			},
			Refresh: domainoauth.RefreshToken{
				ID:        newID(),
				GrantID:   grant.ID,
				TokenHash: "retry-refresh",
				CreatedAt: now,
				ExpiresAt: now.Add(time.Hour),
			},
		},
	}))
	stored, err = repository.GetRefreshTokenByHash(ctx, "old-refresh")
	require.NoError(t, err)
	require.NotNil(t, stored.RotatedAt)

	_, err = repository.GetRefreshTokenByHash(ctx, "new-refresh")
	require.ErrorIs(t, err, domainoauth.ErrInvalidGrant, "the failed attempt stored no refresh token")
}

func createUser(t *testing.T, queries *sqlc.Queries, now time.Time) uuid.UUID {
	t.Helper()

	userID := newID()
	_, err := queries.CreateUser(context.Background(), sqlc.CreateUserParams{
		ID:              pgtypeUUID(userID),
		Email:           pgtype.Text{String: "alex@example.com", Valid: true},
		Name:            "Alex Rivera",
		DefaultCurrency: "USD",
		CreatedAt:       pgtypeTimestamptz(now),
		UpdatedAt:       pgtypeTimestamptz(now),
	})
	require.NoError(t, err)

	return userID
}

func newID() uuid.UUID {
	id, err := uuid.NewV7()
	if err != nil {
		panic(err)
	}

	return id
}

func pgtypeUUID(id uuid.UUID) pgtype.UUID {
	return pgtype.UUID{Bytes: id, Valid: true}
}

func pgtypeTimestamptz(value time.Time) pgtype.Timestamptz {
	return pgtype.Timestamptz{Time: value, Valid: true}
}
