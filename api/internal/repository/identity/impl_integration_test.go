//go:build integration
// +build integration

package identity

import (
	"context"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
	domainidentity "github.com/pl3lee/chipin/api/internal/domain/identity"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	repositorydb "github.com/pl3lee/chipin/api/internal/repository/db"
	sqlc "github.com/pl3lee/chipin/api/internal/repository/db/sqlc"
	testpostgres "github.com/pl3lee/chipin/api/internal/testutil/postgres"
	"github.com/stretchr/testify/require"
)

func newTestRepository(t *testing.T) (*SignInRepositoryImpl, *pgxpool.Pool) {
	t.Helper()

	pool := testpostgres.NewPool(t)
	queries := sqlc.New(pool)

	return NewSignInRepository(queries, repositorydb.NewPgxTransactor(pool)), pool
}

func googleSignIn(subject string, email string, verified bool, authoritative bool, at time.Time) domainidentity.ResolveInput {
	return domainidentity.ResolveInput{
		Identity: domainidentity.Identity{
			ID:                 uuid.New(),
			Provider:           domainidentity.ProviderGoogle,
			Subject:            subject,
			Email:              email,
			EmailVerified:      verified,
			EmailAuthoritative: authoritative,
			CreatedAt:          at,
			UpdatedAt:          at,
		},
		NewUser: domainuser.User{
			ID:        uuid.New(),
			Name:      "New Person",
			CreatedAt: at,
			UpdatedAt: at,
		},
	}
}

func appleSignIn(subject string, email string, verified bool, at time.Time) domainidentity.ResolveInput {
	return domainidentity.ResolveInput{
		Identity: domainidentity.Identity{
			ID:                 uuid.New(),
			Provider:           domainidentity.ProviderApple,
			Subject:            subject,
			ClientID:           "app.chipin.test",
			Email:              email,
			EmailVerified:      verified,
			EmailAuthoritative: verified && !domainidentity.IsPrivateRelayEmail(email),
			IsPrivateEmail:     domainidentity.IsPrivateRelayEmail(email),
			CreatedAt:          at,
			UpdatedAt:          at,
		},
		NewUser: domainuser.User{
			ID:        uuid.New(),
			Name:      "Apple Person",
			CreatedAt: at,
			UpdatedAt: at,
		},
	}
}

func TestResolveSignInCreatesAMember(t *testing.T) {
	t.Parallel()

	repository, _ := newTestRepository(t)
	now := time.Date(2026, 7, 19, 12, 0, 0, 0, time.UTC)
	input := googleSignIn("google-first", "  Person@Example.COM  ", true, true, now)
	input.NewUser.Name = "First Profile"
	input.NewUser.AvatarURL = "https://images.example.test/first.png"

	resolved, err := repository.ResolveSignIn(t.Context(), input)
	require.NoError(t, err)
	require.Empty(t, cmp.Diff(domainuser.User{
		ID:              input.NewUser.ID,
		HasIdentity:     true,
		Email:           "person@example.com",
		Name:            "First Profile",
		AvatarURL:       input.NewUser.AvatarURL,
		DefaultCurrency: domainuser.DefaultCurrency,
		CreatedAt:       now,
		UpdatedAt:       now,
	}, resolved.User))
	require.Equal(t, "person@example.com", resolved.Identity.NormalizedEmail())
	require.True(t, resolved.Identity.EmailAuthoritative)
	require.False(t, resolved.User.IsPlaceholder())
}

func TestResolveSignInReusesTheSubjectAndRefreshesTheIdentity(t *testing.T) {
	t.Parallel()

	repository, _ := newTestRepository(t)
	now := time.Date(2026, 7, 19, 12, 0, 0, 0, time.UTC)
	first := googleSignIn("google-same", "person@example.com", true, true, now)
	created, err := repository.ResolveSignIn(t.Context(), first)
	require.NoError(t, err)

	second := googleSignIn("google-same", "renamed@example.com", true, true, now.Add(time.Hour))
	second.Identity.ID = uuid.New()
	resolvedAgain, err := repository.ResolveSignIn(t.Context(), second)
	require.NoError(t, err)
	require.Equal(t, created.User.ID, resolvedAgain.User.ID)
	require.Equal(t, "renamed@example.com", resolvedAgain.Identity.NormalizedEmail())

	// A repeat sign-in without an email claim must not erase the stored one.
	third := googleSignIn("google-same", "", false, false, now.Add(2*time.Hour))
	resolvedThird, err := repository.ResolveSignIn(t.Context(), third)
	require.NoError(t, err)
	require.Equal(t, "renamed@example.com", resolvedThird.Identity.NormalizedEmail())
}

func TestResolveSignInClaimsAPlaceholderInPlace(t *testing.T) {
	t.Parallel()

	repository, pool := newTestRepository(t)
	now := time.Date(2026, 7, 19, 12, 0, 0, 0, time.UTC)
	creatorID := uuid.MustParse("019f77a3-0002-7000-8000-000000000001")
	placeholderID := uuid.MustParse("019f77a3-0002-7000-8000-000000000002")

	_, err := repository.queries.CreateUser(t.Context(), sqlc.CreateUserParams{
		ID:              pgtypeUUID(creatorID),
		Email:           pgtypeText("creator@example.com"),
		Name:            "Creator",
		DefaultCurrency: "EUR",
		CreatedAt:       pgtypeTimestamptz(now),
		UpdatedAt:       pgtypeTimestamptz(now),
	})
	require.NoError(t, err)
	_, err = repository.queries.CreateUser(t.Context(), sqlc.CreateUserParams{
		ID:              pgtypeUUID(placeholderID),
		Email:           pgtypeText("grandma@example.com"),
		Name:            "Grandma",
		DefaultCurrency: "GBP",
		CreatedByUserID: pgtypeUUID(creatorID),
		CreatedAt:       pgtypeTimestamptz(now),
		UpdatedAt:       pgtypeTimestamptz(now),
	})
	require.NoError(t, err)

	conversionID := uuid.MustParse("019f77a3-0002-7000-8000-000000000004")
	_, err = pool.Exec(t.Context(), `
		INSERT INTO currency_conversions (id, person_low_id, person_high_id, currency, rates_date, legs, created_by_user_id, created_at)
		VALUES ($1, LEAST($2::uuid, $3::uuid), GREATEST($2::uuid, $3::uuid), 'CAD', '2026-07-19', '[]'::jsonb, $4, $5)
	`, conversionID, placeholderID, creatorID, creatorID, now)
	require.NoError(t, err)

	input := googleSignIn("google-grandma", "grandma@example.com", true, false, now.Add(time.Hour))
	input.NewUser.Name = "Margaret Chen"
	input.NewUser.AvatarURL = "https://images.example.test/grandma.png"
	resolved, err := repository.ResolveSignIn(t.Context(), input)
	require.NoError(t, err)
	require.Empty(t, cmp.Diff(domainuser.User{
		ID:              placeholderID,
		HasIdentity:     true,
		Email:           "grandma@example.com",
		Name:            "Margaret Chen",
		AvatarURL:       "https://images.example.test/grandma.png",
		DefaultCurrency: "GBP",
		CreatedByUserID: creatorID,
		CreatedAt:       now,
		UpdatedAt:       now.Add(time.Hour),
	}, resolved.User))

	var conversionRows int
	require.NoError(t, pool.QueryRow(t.Context(), `
		SELECT count(*) FROM currency_conversions
		WHERE person_low_id = LEAST($1::uuid, $2::uuid) AND person_high_id = GREATEST($1::uuid, $2::uuid)
	`, placeholderID, creatorID).Scan(&conversionRows))
	require.Equal(t, 1, conversionRows, "the claim keeps the placeholder's id, so its conversion stays")
}

func TestResolveSignInDoesNotLinkANonAuthoritativeClaim(t *testing.T) {
	t.Parallel()

	repository, pool := newTestRepository(t)
	now := time.Date(2026, 7, 19, 12, 30, 0, 0, time.UTC)

	member, err := repository.ResolveSignIn(t.Context(), googleSignIn("google-member", "shared@example.com", true, true, now))
	require.NoError(t, err)

	// Verified but not authoritative (a consumer address outside Google's own
	// domains) creates a separate person and does not keep the address.
	impostor := googleSignIn("google-impostor", "Shared@Example.com", true, false, now.Add(time.Hour))
	impostor.NewUser.Name = "Second Member"
	resolved, err := repository.ResolveSignIn(t.Context(), impostor)
	require.NoError(t, err)
	require.NotEqual(t, member.User.ID, resolved.User.ID)
	require.Empty(t, resolved.User.Email)

	unchanged, err := repository.GetUserByIdentity(t.Context(), domainidentity.Identity{Provider: domainidentity.ProviderGoogle, Subject: "google-member"})
	require.NoError(t, err)
	require.Empty(t, cmp.Diff(member.User, unchanged))
	require.Equal(t, 1, countUsersByEmail(t, pool, "shared@example.com"))
}

func TestResolveSignInLinksAcrossProvidersInBothOrders(t *testing.T) {
	t.Parallel()

	now := time.Date(2026, 7, 19, 13, 0, 0, 0, time.UTC)

	t.Run("google first then apple", func(t *testing.T) {
		t.Parallel()

		repository, _ := newTestRepository(t)
		google, err := repository.ResolveSignIn(t.Context(), googleSignIn("google-person", "person@gmail.com", true, true, now))
		require.NoError(t, err)

		apple, err := repository.ResolveSignIn(t.Context(), appleSignIn("apple-person", "person@gmail.com", true, now.Add(time.Hour)))
		require.NoError(t, err)
		require.Equal(t, google.User.ID, apple.User.ID)
	})

	t.Run("apple first then google", func(t *testing.T) {
		t.Parallel()

		repository, _ := newTestRepository(t)
		apple, err := repository.ResolveSignIn(t.Context(), appleSignIn("apple-person", "person@gmail.com", true, now))
		require.NoError(t, err)

		google, err := repository.ResolveSignIn(t.Context(), googleSignIn("google-person", "person@gmail.com", true, true, now.Add(time.Hour)))
		require.NoError(t, err)
		require.Equal(t, apple.User.ID, google.User.ID)
	})

}

func TestResolveSignInDoesNotClaimAPlaceholderWithAnUnauthoritativeAppleAddress(t *testing.T) {
	t.Parallel()

	repository, _ := newTestRepository(t)
	now := time.Date(2026, 7, 19, 14, 0, 0, 0, time.UTC)
	placeholderID := uuid.MustParse("019f77a3-0005-7000-8000-000000000001")
	_, err := repository.queries.CreateUser(t.Context(), sqlc.CreateUserParams{
		ID:              pgtypeUUID(placeholderID),
		Email:           pgtypeText("hidden@example.com"),
		Name:            "Hidden Placeholder",
		DefaultCurrency: "USD",
		CreatedAt:       pgtypeTimestamptz(now),
		UpdatedAt:       pgtypeTimestamptz(now),
	})
	require.NoError(t, err)

	resolved, err := repository.ResolveSignIn(t.Context(), appleSignIn("apple-hidden", "hidden@example.com", false, now))
	require.NoError(t, err)
	require.NotEqual(t, placeholderID, resolved.User.ID)
	require.Empty(t, resolved.User.Email)
}

func TestResolveSignInConcurrently(t *testing.T) {
	t.Parallel()

	repository, pool := newTestRepository(t)
	now := time.Date(2026, 7, 19, 13, 0, 0, 0, time.UTC)
	const workers = 12
	type result struct {
		user domainuser.User
		err  error
	}
	start := make(chan struct{})
	results := make(chan result, workers)
	for range workers {
		go func() {
			<-start
			resolved, err := repository.ResolveSignIn(t.Context(), googleSignIn("concurrent-google-subject", "concurrent@example.com", true, true, now))
			results <- result{user: resolved.User, err: err}
		}()
	}
	close(start)

	var winningID uuid.UUID
	for range workers {
		resolved := <-results
		require.NoError(t, resolved.err)
		if winningID == uuid.Nil {
			winningID = resolved.user.ID
		}
		require.Equal(t, winningID, resolved.user.ID)
	}

	require.Equal(t, 1, countIdentities(t, pool, "google", "concurrent-google-subject"))
}

func TestResolveSignInPropagatesInfrastructureFailure(t *testing.T) {
	t.Parallel()

	repository, _ := newTestRepository(t)
	ctx, cancel := context.WithCancel(t.Context())
	cancel()

	_, err := repository.ResolveSignIn(ctx, googleSignIn("google-canceled", "canceled@example.com", true, true, time.Now()))
	require.Error(t, err)
}

func countUsersByEmail(t *testing.T, pool *pgxpool.Pool, email string) int {
	t.Helper()

	var count int
	require.NoError(t, pool.QueryRow(t.Context(), "SELECT count(*) FROM users WHERE email = $1", email).Scan(&count))

	return count
}

func countIdentities(t *testing.T, pool *pgxpool.Pool, provider string, subject string) int {
	t.Helper()

	var count int
	require.NoError(t, pool.QueryRow(t.Context(), "SELECT count(*) FROM sign_in_identities WHERE provider = $1 AND subject = $2", provider, subject).Scan(&count))

	return count
}
