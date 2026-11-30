//go:build integration
// +build integration

package api_key

import (
	"context"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"
	"github.com/google/uuid"
	domainapikey "github.com/pl3lee/chipin/api/internal/domain/api_key"
	sqlc "github.com/pl3lee/chipin/api/internal/repository/db/sqlc"
	testpostgres "github.com/pl3lee/chipin/api/internal/testutil/postgres"
	"github.com/stretchr/testify/require"
)

func newTestAPIKeyRepository(t *testing.T) (*APIKeyRepositoryImpl, uuid.UUID, uuid.UUID, time.Time) {
	t.Helper()

	pool := testpostgres.NewPool(t)
	now := time.Date(2026, 4, 20, 15, 30, 0, 0, time.UTC)
	userID := uuid.MustParse("019d37b8-7111-7aaa-8aaa-111111111111")
	otherUserID := uuid.MustParse("019d37b8-7111-7bbb-8bbb-222222222222")

	_, err := pool.Exec(t.Context(), "INSERT INTO users (id, email, name, avatar_url, default_currency, created_at, updated_at) VALUES ($1,$2,$3,'','USD',$4,$4), ($5,$6,$7,'','USD',$4,$4)",
		userID, "api-key@example.com", "API Key User", now,
		otherUserID, "other-api-key@example.com", "Other API Key User",
	)
	require.NoError(t, err)
	_, err = pool.Exec(t.Context(), "INSERT INTO sign_in_identities (id, user_id, provider, subject, email, email_verified, created_at, updated_at) VALUES (gen_random_uuid(), $1, 'google', 'test:api-key@example.com', 'api-key@example.com', true, $2, $2), (gen_random_uuid(), $3, 'google', 'test:other-api-key@example.com', 'other-api-key@example.com', true, $2, $2)",
		userID, now, otherUserID)
	require.NoError(t, err)

	return NewAPIKeyRepository(sqlc.New(pool)), userID, otherUserID, now
}

func TestAPIKeyRepositoryLifecycle(t *testing.T) {
	t.Parallel()

	ctx := context.Background()
	repository, userID, otherUserID, now := newTestAPIKeyRepository(t)
	apiKeyID := uuid.MustParse("019d37b8-7112-7aaa-8aaa-111111111111")

	created, err := repository.CreateAPIKey(ctx, domainapikey.APIKey{
		ID: apiKeyID, UserID: userID, Name: " Claude Code ", TokenHash: "token-hash", Prefix: "cik_prefix12", CreatedAt: now,
	})
	require.NoError(t, err)
	require.Empty(t, cmp.Diff(domainapikey.APIKey{
		ID: apiKeyID, UserID: userID, Name: "Claude Code", TokenHash: "token-hash", Prefix: "cik_prefix12", CreatedAt: now,
	}, created))

	found, err := repository.GetAPIKeyByTokenHash(ctx, domainapikey.APIKey{TokenHash: "token-hash"})
	require.NoError(t, err)
	require.Equal(t, apiKeyID, found.ID)
	require.Nil(t, found.LastUsedAt)

	listed, err := repository.ListActiveAPIKeysByUser(ctx, domainapikey.APIKey{UserID: userID})
	require.NoError(t, err)
	require.Len(t, listed, 1)
	require.Equal(t, apiKeyID, listed[0].ID)

	usedAt := now.Add(time.Minute)
	require.NoError(t, repository.TouchAPIKeyLastUsed(ctx, domainapikey.APIKey{ID: apiKeyID, LastUsedAt: &usedAt}))
	touched, err := repository.GetAPIKeyByTokenHash(ctx, domainapikey.APIKey{TokenHash: "token-hash"})
	require.NoError(t, err)
	require.NotNil(t, touched.LastUsedAt)
	require.True(t, touched.LastUsedAt.Equal(usedAt))

	insideMinute := usedAt.Add(30 * time.Second)
	require.NoError(t, repository.TouchAPIKeyLastUsed(ctx, domainapikey.APIKey{ID: apiKeyID, LastUsedAt: &insideMinute}))
	touchedAgain, err := repository.GetAPIKeyByTokenHash(ctx, domainapikey.APIKey{TokenHash: "token-hash"})
	require.NoError(t, err)
	require.True(t, touchedAgain.LastUsedAt.Equal(usedAt))

	nextMinute := usedAt.Add(61 * time.Second)
	require.NoError(t, repository.TouchAPIKeyLastUsed(ctx, domainapikey.APIKey{ID: apiKeyID, LastUsedAt: &nextMinute}))
	touchedLater, err := repository.GetAPIKeyByTokenHash(ctx, domainapikey.APIKey{TokenHash: "token-hash"})
	require.NoError(t, err)
	require.True(t, touchedLater.LastUsedAt.Equal(nextMinute))

	updated, err := repository.UpdateAPIKeyName(ctx, domainapikey.APIKey{ID: apiKeyID, UserID: userID, Name: " Claude Desktop "})
	require.NoError(t, err)
	require.Equal(t, "Claude Desktop", updated.Name)
	require.NotNil(t, updated.LastUsedAt)

	_, err = repository.UpdateAPIKeyName(ctx, domainapikey.APIKey{ID: apiKeyID, UserID: otherUserID, Name: "Wrong User"})
	require.ErrorIs(t, err, domainapikey.ErrAPIKeyNotFound)

	revokedAt := now.Add(2 * time.Hour)
	revoked, err := repository.RevokeAPIKey(ctx, domainapikey.APIKey{ID: apiKeyID, UserID: userID, RevokedAt: &revokedAt})
	require.NoError(t, err)
	require.NotNil(t, revoked.RevokedAt)

	_, err = repository.GetAPIKeyByTokenHash(ctx, domainapikey.APIKey{TokenHash: "missing-token-hash"})
	require.ErrorIs(t, err, domainapikey.ErrAPIKeyNotFound)

	listedAfterRevoke, err := repository.ListActiveAPIKeysByUser(ctx, domainapikey.APIKey{UserID: userID})
	require.NoError(t, err)
	require.Empty(t, listedAfterRevoke)

	_, err = repository.RevokeAPIKey(ctx, domainapikey.APIKey{ID: apiKeyID, UserID: userID, RevokedAt: &revokedAt})
	require.ErrorIs(t, err, domainapikey.ErrAPIKeyNotFound)
}
