//go:build integration
// +build integration

package identity

import (
	"context"
	"fmt"
	"sync"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	domainidentity "github.com/pl3lee/chipin/api/internal/domain/identity"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	repositorydb "github.com/pl3lee/chipin/api/internal/repository/db"
	sqlc "github.com/pl3lee/chipin/api/internal/repository/db/sqlc"
	testpostgres "github.com/pl3lee/chipin/api/internal/testutil/postgres"
	"github.com/stretchr/testify/require"
)

var at = time.Date(2026, 7, 19, 12, 0, 0, 0, time.UTC)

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
	// domains) creates a separate person; the first member owns the address, so
	// the new person does not keep it.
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

func TestResolveSignInDoesNotLinkBackAProviderThePersonDisconnected(t *testing.T) {
	t.Parallel()

	now := time.Date(2026, 7, 19, 14, 0, 0, 0, time.UTC)
	repository, _ := newTestRepository(t)

	google, err := repository.ResolveSignIn(t.Context(), googleSignIn("google-person", "person@gmail.com", true, true, now))
	require.NoError(t, err)
	apple, err := repository.ResolveSignIn(t.Context(), appleSignIn("apple-person", "person@gmail.com", true, now.Add(time.Hour)))
	require.NoError(t, err)
	require.Equal(t, google.User.ID, apple.User.ID)

	_, err = repository.DetachIdentity(t.Context(), domainidentity.DetachInput{
		UserID:   google.User.ID,
		Provider: domainidentity.ProviderGoogle,
		At:       now.Add(2 * time.Hour),
	})
	require.NoError(t, err)

	again, err := repository.ResolveSignIn(t.Context(), googleSignIn("google-person", "person@gmail.com", true, true, now.Add(3*time.Hour)))
	require.NoError(t, err)
	require.NotEqual(t, google.User.ID, again.User.ID)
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

func TestResolveSignInDoesNotClaimAPlaceholderWithAnUnverifiedGoogleAddress(t *testing.T) {
	t.Parallel()

	repository, pool := newTestRepository(t)
	input := googleSignIn("unverified-google", "victim@example.com", false, false, at)
	placeholderID := uuid.New()
	_, err := pool.Exec(t.Context(), "INSERT INTO users (id, email, name, avatar_url, default_currency, created_at, updated_at) VALUES ($1, 'victim@example.com', 'Victim', '', 'CAD', now(), now())", placeholderID)
	require.NoError(t, err)

	resolved, err := repository.ResolveSignIn(t.Context(), input)
	require.NoError(t, err)
	require.NotEqual(t, placeholderID, resolved.User.ID, "an unverified address must not claim the placeholder")
	require.Empty(t, resolved.User.Email, "the placeholder still owns the address")
}

func TestResolveSignInDoesNotLinkASecondIdentityOfTheSameProvider(t *testing.T) {
	t.Parallel()

	repository, _ := newTestRepository(t)
	first, err := repository.ResolveSignIn(t.Context(), googleSignIn("old-employee", "sam@corp.example", true, true, at))
	require.NoError(t, err)
	second, err := repository.ResolveSignIn(t.Context(), googleSignIn("new-employee", "sam@corp.example", true, true, at))
	require.NoError(t, err)
	require.NotEqual(t, first.User.ID, second.User.ID, "a second Google account must not take over the first member")
	require.Empty(t, second.User.Email, "the first member still owns the address")
}

func TestResolveSignInLinksOneGoogleIdentityPerPerson(t *testing.T) {
	t.Parallel()

	repository, _ := newTestRepository(t)
	owner, err := repository.ResolveSignIn(t.Context(), appleSignIn("apple-owner", "race@example.com", true, at))
	require.NoError(t, err)

	const signIns = 8
	results := make([]domainidentity.Resolved, signIns)
	errs := make([]error, signIns)
	var wait sync.WaitGroup
	start := make(chan struct{})
	for i := 0; i < signIns; i++ {
		wait.Add(1)
		go func(i int) {
			defer wait.Done()
			<-start
			results[i], errs[i] = repository.ResolveSignIn(t.Context(), googleSignIn(fmt.Sprintf("google-race-%d", i), "race@example.com", true, true, at))
		}(i)
	}
	close(start)
	wait.Wait()

	linked := 0
	for i, resolved := range results {
		require.NoError(t, errs[i])
		if resolved.User.ID == owner.User.ID {
			linked++
		} else {
			require.Empty(t, resolved.User.Email, "the owner keeps the address")
		}
	}
	require.Equal(t, 1, linked, "one person never holds two identities from the same provider")
}

func TestResolveSignInDoesNotLinkWhenTheMemberHasASameProviderIdentity(t *testing.T) {
	t.Parallel()

	repository, _ := newTestRepository(t)
	google, err := repository.ResolveSignIn(t.Context(), googleSignIn("google-owner", "shared@gmail.com", true, true, at))
	require.NoError(t, err)
	apple, err := repository.ResolveSignIn(t.Context(), appleSignIn("apple-linked", "shared@gmail.com", true, at))
	require.NoError(t, err)
	require.Equal(t, google.User.ID, apple.User.ID, "an Apple identity links to the Google member")

	other, err := repository.ResolveSignIn(t.Context(), googleSignIn("google-second", "shared@gmail.com", true, true, at))
	require.NoError(t, err)
	require.NotEqual(t, google.User.ID, other.User.ID, "the member already has a Google identity")
	require.Empty(t, other.User.Email, "the member still owns the address")
}

func TestResolveSignInKeepsAVerifiedGoogleAddressNoOneOwns(t *testing.T) {
	t.Parallel()

	repository, _ := newTestRepository(t)
	resolved, err := repository.ResolveSignIn(t.Context(), googleSignIn("verified-outlook", "me@outlook.example", true, false, at))
	require.NoError(t, err)
	require.Equal(t, "me@outlook.example", resolved.User.Email)
}

func TestResolveSignInDoesNotAttachToAPersonBeingDeleted(t *testing.T) {
	t.Parallel()

	repository, pool := newTestRepository(t)
	owner, err := repository.ResolveSignIn(t.Context(), googleSignIn("owner", "p@gmail.com", true, true, at))
	require.NoError(t, err)

	tx, err := pool.BeginTx(t.Context(), pgx.TxOptions{})
	require.NoError(t, err)
	defer func() { _ = tx.Rollback(t.Context()) }()
	for _, statement := range []string{
		"SELECT id FROM users WHERE id = $1 FOR NO KEY UPDATE",
		"DELETE FROM sign_in_identities WHERE user_id = $1",
		"UPDATE users SET email = NULL, deleted_at = now() WHERE id = $1",
	} {
		_, err = tx.Exec(t.Context(), statement, owner.User.ID)
		require.NoError(t, err)
	}

	done := make(chan error, 1)
	go func() {
		_, signInErr := repository.ResolveSignIn(t.Context(), appleSignIn("late-apple", "p@gmail.com", true, at))
		done <- signInErr
	}()
	time.Sleep(700 * time.Millisecond)
	require.NoError(t, tx.Commit(t.Context()))
	require.NoError(t, <-done)

	var identities int
	require.NoError(t, pool.QueryRow(t.Context(), "SELECT count(*) FROM sign_in_identities WHERE user_id = $1", owner.User.ID).Scan(&identities))
	require.Zero(t, identities, "the identity must not attach to a deleted person")

	_, err = repository.ResolveSignIn(t.Context(), appleSignIn("late-apple", "p@gmail.com", true, at))
	require.NoError(t, err, "the Apple ID must be able to sign in")
}

func TestResolveSignInKeepsClientIDWhenNoNewRefreshToken(t *testing.T) {
	t.Parallel()

	repository, _ := newTestRepository(t)
	first := appleSignIn("apple-client", "p@x.example", true, at)
	first.Identity.ClientID, first.Identity.RefreshToken = "bundle", "bundle-token"
	_, err := repository.ResolveSignIn(t.Context(), first)
	require.NoError(t, err)

	second := appleSignIn("apple-client", "p@x.example", true, at)
	second.Identity.ClientID = "services"
	resolved, err := repository.ResolveSignIn(t.Context(), second)
	require.NoError(t, err)
	require.Equal(t, "bundle", resolved.Identity.ClientID, "the stored token belongs to the client it was issued to")
}

func TestResolveSignInClearsAuthoritativeWhenTheProviderReportsUnverified(t *testing.T) {
	t.Parallel()

	repository, _ := newTestRepository(t)
	first := googleSignIn("changed-google", "person@gmail.com", true, true, at)
	_, err := repository.ResolveSignIn(t.Context(), first)
	require.NoError(t, err)

	second := googleSignIn("changed-google", "person@gmail.com", false, false, at)
	resolved, err := repository.ResolveSignIn(t.Context(), second)
	require.NoError(t, err)
	require.False(t, resolved.Identity.EmailVerified)
	require.False(t, resolved.Identity.EmailAuthoritative)
}

func TestResolveSignInLetsOneSubjectClaimAPlaceholder(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name                string
		loser               func(email string) domainidentity.ResolveInput
		winnerAuthoritative bool
		wantLinked          bool
	}{
		{
			name: "a second Google subject becomes a new person",
			loser: func(email string) domainidentity.ResolveInput {
				return googleSignIn("google-loser", email, true, true, at)
			},
			winnerAuthoritative: true,
		},
		{
			name:                "an authoritative Apple subject still links to an authoritative winner",
			loser:               func(email string) domainidentity.ResolveInput { return appleSignIn("apple-loser", email, true, at) },
			winnerAuthoritative: true,
			wantLinked:          true,
		},
		{
			name: "an authoritative Apple subject does not take a non-authoritative winner's placeholder",
			loser: func(email string) domainidentity.ResolveInput {
				return appleSignIn("apple-authoritative-loser", email, true, at)
			},
			winnerAuthoritative: false,
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			repository, pool := newTestRepository(t)
			email := fmt.Sprintf("claim-race-%s@gmail.com", uuid.NewString())
			placeholderID := seedPlaceholder(t, pool, email)

			tx, err := pool.BeginTx(t.Context(), pgx.TxOptions{})
			require.NoError(t, err)
			defer func() { _ = tx.Rollback(t.Context()) }()
			_, err = tx.Exec(t.Context(), "SELECT id FROM users WHERE email = $1 FOR NO KEY UPDATE", email)
			require.NoError(t, err)
			_, err = tx.Exec(t.Context(),
				"INSERT INTO sign_in_identities (id, user_id, provider, subject, email, email_verified, email_authoritative, is_private_email, created_at, updated_at) "+
					"VALUES ($1, $2, 'google', 'google-winner', $3, TRUE, $5, FALSE, $4, $4)",
				uuid.New(), placeholderID, email, at, tt.winnerAuthoritative)
			require.NoError(t, err)

			type result struct {
				resolved domainidentity.Resolved
				err      error
			}
			done := make(chan result, 1)
			go func() {
				resolved, resolveErr := repository.ResolveSignIn(t.Context(), tt.loser(email))
				done <- result{resolved: resolved, err: resolveErr}
			}()

			waitForLock(t, pool)
			require.NoError(t, tx.Commit(t.Context()))
			got := <-done
			require.NoError(t, got.err)
			var identities int
			require.NoError(t, pool.QueryRow(t.Context(), "SELECT count(*) FROM sign_in_identities WHERE user_id = $1", placeholderID).Scan(&identities))
			if tt.wantLinked {
				require.Equal(t, placeholderID, got.resolved.User.ID)
				require.Equal(t, 2, identities)
				return
			}
			require.NotEqual(t, placeholderID, got.resolved.User.ID)
			require.Empty(t, got.resolved.User.Email)
			require.Equal(t, 1, identities)
		})
	}
}

func TestResolveSignInRetriesWhenASameProviderLinkLosesTheRace(t *testing.T) {
	t.Parallel()

	repository, pool := newTestRepository(t)
	email := fmt.Sprintf("link-race-%s@gmail.com", uuid.NewString())
	owner, err := repository.ResolveSignIn(t.Context(), appleSignIn("apple-owner", email, true, at))
	require.NoError(t, err)

	tx, err := pool.BeginTx(t.Context(), pgx.TxOptions{})
	require.NoError(t, err)
	defer func() { _ = tx.Rollback(t.Context()) }()
	_, err = tx.Exec(t.Context(),
		"INSERT INTO sign_in_identities (id, user_id, provider, subject, email, email_verified, email_authoritative, is_private_email, created_at, updated_at) "+
			"VALUES ($1, $2, 'google', 'google-winner', $3, TRUE, TRUE, FALSE, $4, $4)",
		uuid.New(), owner.User.ID, email, at)
	require.NoError(t, err)

	type result struct {
		resolved domainidentity.Resolved
		err      error
	}
	done := make(chan result, 1)
	go func() {
		resolved, resolveErr := repository.ResolveSignIn(t.Context(), googleSignIn("google-loser", email, true, true, at))
		done <- result{resolved: resolved, err: resolveErr}
	}()

	waitForQueryLock(t, pool, "INSERT INTO sign_in_identities")
	require.NoError(t, tx.Commit(t.Context()))
	got := <-done
	require.NoError(t, got.err)
	require.NotEqual(t, owner.User.ID, got.resolved.User.ID, "a link that loses the unique race must retry into a new person")
	require.Empty(t, got.resolved.User.Email)

	var googleIdentities int
	require.NoError(t, pool.QueryRow(t.Context(), "SELECT count(*) FROM sign_in_identities WHERE user_id = $1 AND provider = 'google'", owner.User.ID).Scan(&googleIdentities))
	require.Equal(t, 1, googleIdentities, "the winner keeps the only Google identity")
}

func seedPlaceholder(t *testing.T, pool *pgxpool.Pool, email string) uuid.UUID {
	t.Helper()

	id := uuid.New()
	_, err := pool.Exec(t.Context(),
		"INSERT INTO users (id, email, name, created_at, updated_at) VALUES ($1, $2, 'Placeholder', $3, $3)",
		id, email, at)
	require.NoError(t, err)

	return id
}

func TestResolveSignInDoesNotUseARelayAddressAsThePersonEmail(t *testing.T) {
	t.Parallel()

	repository, _ := newTestRepository(t)
	resolved, err := repository.ResolveSignIn(t.Context(), appleSignIn("apple-relay", "ada@privaterelay.appleid.com", true, at))
	require.NoError(t, err)
	require.Empty(t, resolved.User.Email)
}

func TestGetUserByAuthoritativeEmailRefusesASecondIdentityOfTheProvider(t *testing.T) {
	t.Parallel()

	repository, pool := newTestRepository(t)
	email := fmt.Sprintf("provider-rule-%s@gmail.com", uuid.NewString())
	owner, err := repository.ResolveSignIn(t.Context(), appleSignIn("apple-owner", email, true, at))
	require.NoError(t, err)

	_, err = pool.Exec(t.Context(),
		"INSERT INTO sign_in_identities (id, user_id, provider, subject, email, email_verified, email_authoritative, is_private_email, created_at, updated_at) "+
			"VALUES ($1, $2, 'google', 'google-same-person', $3, TRUE, TRUE, FALSE, $4, $4)",
		uuid.New(), owner.User.ID, email, at)
	require.NoError(t, err)

	_, err = repository.GetUserByAuthoritativeEmail(t.Context(), domainidentity.Identity{
		Provider: domainidentity.ProviderGoogle,
		Email:    email,
	})
	require.ErrorIs(t, err, domainuser.ErrUserNotFound)
}

func waitForLock(t *testing.T, pool *pgxpool.Pool) {
	t.Helper()

	deadline := time.Now().Add(5 * time.Second)
	for time.Now().Before(deadline) {
		var waiting int
		require.NoError(t, pool.QueryRow(t.Context(),
			"SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'").
			Scan(&waiting))
		if waiting > 0 {
			return
		}
		time.Sleep(10 * time.Millisecond)
	}
	require.FailNow(t, "the sign-in never blocked")
}

func waitForQueryLock(t *testing.T, pool *pgxpool.Pool, fragment string) {
	t.Helper()

	deadline := time.Now().Add(5 * time.Second)
	for time.Now().Before(deadline) {
		var waiting int
		require.NoError(t, pool.QueryRow(t.Context(),
			"SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock' AND query LIKE '%' || $1 || '%'",
			fragment).Scan(&waiting))
		if waiting > 0 {
			return
		}
		time.Sleep(10 * time.Millisecond)
	}
	require.FailNow(t, "the sign-in never blocked")
}
