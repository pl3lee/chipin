//go:build integration
// +build integration

package oauth_test

import (
	"context"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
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
	client := createClient(t, repository, now)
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

func createClient(t *testing.T, repository *oauthrepo.RepositoryImpl, now time.Time) domainoauth.Client {
	t.Helper()

	client, err := repository.UpsertClient(context.Background(), domainoauth.Client{
		ID:           domainoauth.ClientIDPrefix + "transaction",
		Kind:         domainoauth.ClientKindRegistered,
		Name:         "Claude Code",
		RedirectURIs: []string{"https://claude.ai/callback"},
		GrantTypes:   domainoauth.DefaultGrantTypes,
		IssuedAt:     now,
	})
	require.NoError(t, err)

	return client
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

// A decision consumes the request and stores the code as one write. A failing
// insert must leave the consent pending so the person can decide again.
func TestDecideAuthorizationRequestLeavesTheRequestPendingWhenTheCodeInsertFails(t *testing.T) {
	t.Parallel()

	ctx := context.Background()
	pool := testpostgres.NewPool(t)
	queries := sqlc.New(pool)
	repository := oauthrepo.NewOAuthRepository(queries, repositorydb.NewPgxTransactor(pool))
	now := time.Now().UTC()

	userID := createUser(t, queries, now)
	client := createClient(t, repository, now)
	request, err := repository.CreateAuthorizationRequest(ctx, domainoauth.AuthorizationRequest{
		ID:            newID(),
		ClientID:      client.ID,
		RedirectURI:   "https://claude.ai/callback",
		CodeChallenge: "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
		Scopes:        domainoauth.NewScopeSet(domainoauth.ScopeRead),
		State:         "state-1",
		ExpiresAt:     now.Add(domainoauth.AuthorizationRequestTTL),
		CreatedAt:     now,
	})
	require.NoError(t, err)

	code := func(id uuid.UUID, hash string) *domainoauth.AuthorizationCode {
		return &domainoauth.AuthorizationCode{
			ID:            id,
			RequestID:     request.ID,
			UserID:        userID,
			ClientID:      client.ID,
			RedirectURI:   request.RedirectURI,
			CodeChallenge: request.CodeChallenge,
			Scopes:        request.Scopes,
			CodeHash:      hash,
			ExpiresAt:     now.Add(domainoauth.AuthorizationCodeTTL),
			CreatedAt:     now,
		}
	}

	// A code row that already exists makes the insert after the consumption
	// fail.
	takenID := newID()
	_, err = queries.CreateOAuthAuthorizationCode(ctx, sqlc.CreateOAuthAuthorizationCodeParams{
		ID:            pgtypeUUID(takenID),
		RequestID:     pgtypeUUID(request.ID),
		UserID:        pgtypeUUID(userID),
		ClientID:      client.ID,
		RedirectUri:   request.RedirectURI,
		CodeChallenge: request.CodeChallenge,
		Scope:         request.Scopes.String(),
		CodeHash:      "taken-code",
		ExpiresAt:     pgtypeTimestamptz(now.Add(time.Minute)),
		CreatedAt:     pgtypeTimestamptz(now),
	})
	require.NoError(t, err)

	err = repository.DecideAuthorizationRequest(ctx, domainoauth.DecideAuthorizationRequestInput{
		RequestID: request.ID,
		UsedAt:    now,
		Code:      code(takenID, "new-code"),
	})
	require.Error(t, err)

	stored, err := repository.GetAuthorizationRequest(ctx, request.ID)
	require.NoError(t, err)
	require.Nil(t, stored.UsedAt, "the failed insert must not consume the request")
	_, err = queries.GetOAuthAuthorizationCodeByHash(ctx, "new-code")
	require.ErrorIs(t, err, pgx.ErrNoRows)

	// The retry consumes the request and stores its code.
	require.NoError(t, repository.DecideAuthorizationRequest(ctx, domainoauth.DecideAuthorizationRequestInput{
		RequestID: request.ID,
		UsedAt:    now,
		Code:      code(newID(), "retry-code"),
	}))
	stored, err = repository.GetAuthorizationRequest(ctx, request.ID)
	require.NoError(t, err)
	require.NotNil(t, stored.UsedAt)
	_, err = queries.GetOAuthAuthorizationCodeByHash(ctx, "retry-code")
	require.NoError(t, err)
}

// A narrowing refresh commits the narrower scope with the rotation and the new
// pair. A failing insert must leave the grant as wide as it was, or the client
// loses scope it never gave up while getting an error.
func TestRotateRefreshTokenLeavesTheGrantScopeUnchangedWhenTheInsertFails(t *testing.T) {
	t.Parallel()

	ctx := context.Background()
	pool := testpostgres.NewPool(t)
	queries := sqlc.New(pool)
	repository := oauthrepo.NewOAuthRepository(queries, repositorydb.NewPgxTransactor(pool))
	now := time.Now().UTC()

	userID := createUser(t, queries, now)
	client := createClient(t, repository, now)
	grant, err := repository.CreateGrant(ctx, domainoauth.Grant{
		ID:        newID(),
		UserID:    userID,
		ClientID:  client.ID,
		Scopes:    domainoauth.NewScopeSet(domainoauth.ScopeRead, domainoauth.ScopeWrite),
		CreatedAt: now,
	})
	require.NoError(t, err)

	current, err := repository.CreateRefreshToken(ctx, domainoauth.RefreshToken{
		ID:        newID(),
		GrantID:   grant.ID,
		TokenHash: "wide-refresh",
		CreatedAt: now,
		ExpiresAt: now.Add(time.Hour),
	})
	require.NoError(t, err)

	// An access token row that already exists makes the insert after the
	// rotation and the narrowing fail.
	takenID := newID()
	_, err = repository.CreateAccessToken(ctx, domainoauth.AccessToken{
		ID:        takenID,
		GrantID:   grant.ID,
		TokenHash: "taken-access",
		CreatedAt: now,
		ExpiresAt: now.Add(time.Hour),
	})
	require.NoError(t, err)

	narrowed := domainoauth.NewScopeSet(domainoauth.ScopeRead)
	rotatedAt := now
	rotate := func(accessID uuid.UUID, scopes *domainoauth.ScopeSet) error {
		return repository.RotateRefreshToken(ctx, domainoauth.RotateRefreshTokenInput{
			Current: domainoauth.RefreshToken{ID: current.ID, RotatedAt: &rotatedAt},
			Scopes:  scopes,
			Issue: domainoauth.TokenIssue{
				Access: domainoauth.AccessToken{
					ID:        accessID,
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
	}
	require.Error(t, rotate(takenID, &narrowed))

	stored, err := repository.GetGrant(ctx, grant.ID)
	require.NoError(t, err)
	require.Equal(t, []string{"api.read", "api.write"}, stored.Scopes.List(), "the failed insert must not narrow the grant")

	// The retry rotates, narrows and issues the pair in one write.
	require.NoError(t, rotate(newID(), &narrowed))
	stored, err = repository.GetGrant(ctx, grant.ID)
	require.NoError(t, err)
	require.Equal(t, []string{"api.read"}, stored.Scopes.List())
}
