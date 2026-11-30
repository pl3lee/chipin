//go:build integration
// +build integration

package agent_auth

import (
	"context"
	"sync"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"
	"github.com/google/go-cmp/cmp/cmpopts"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	domainagentauth "github.com/pl3lee/chipin/api/internal/domain/agent_auth"
	domainapikey "github.com/pl3lee/chipin/api/internal/domain/api_key"
	repositorydb "github.com/pl3lee/chipin/api/internal/repository/db"
	sqlc "github.com/pl3lee/chipin/api/internal/repository/db/sqlc"
	testpostgres "github.com/pl3lee/chipin/api/internal/testutil/postgres"
	"github.com/stretchr/testify/require"
)

func TestAgentAuthRepositoryImplRegistrationLifecycleIntegration(t *testing.T) {
	t.Parallel()

	ctx := context.Background()
	pool := testpostgres.NewPool(t)
	queries := sqlc.New(pool)
	repo := NewAgentAuthRepository(queries, repositorydb.NewPgxTransactor(pool))

	now := time.Date(2026, 9, 26, 15, 0, 0, 0, time.UTC)
	userID := uuid.MustParse("019d37b8-7201-7aaa-8aaa-111111111111")
	registrationID := uuid.MustParse("019d37b8-7203-7aaa-8aaa-333333333333")
	credentialAPIKeyID := uuid.MustParse("019d37b8-7205-7aaa-8aaa-555555555555")
	coveringAPIKeyID := uuid.MustParse("019d37b8-7206-7aaa-8aaa-666666666666")
	missingID := uuid.MustParse("019d37b8-7204-7aaa-8aaa-444444444444")

	_, err := pool.Exec(ctx, `INSERT INTO users (id, email, name, avatar_url, created_at, updated_at) VALUES ($1,$2,$3,'',$4,$4)`,
		userID, "agent-auth@example.com", "Agent Auth User", now)
	require.NoError(t, err)
	_, err = pool.Exec(ctx, `INSERT INTO sign_in_identities (id, user_id, provider, subject, email, email_verified, created_at, updated_at) VALUES (gen_random_uuid(), $1, 'google', $2, $3, true, $4, $4)`,
		userID, "test:agent-auth@example.com", "agent-auth@example.com", now)
	require.NoError(t, err)

	created, createErr := repo.CreateRegistration(ctx, domainagentauth.Registration{
		ID:                  registrationID,
		RegistrationType:    domainagentauth.RegistrationTypeServiceAuth,
		Status:              domainagentauth.RegistrationStatusPending,
		LoginHint:           "billy@example.com",
		ClaimTokenHash:      "claim-token-hash",
		ClaimTokenExpiresAt: now.Add(24 * time.Hour),
		ClientIP:            "203.0.113.10",
		ClientUserAgent:     "test-agent/1.0",
		CreatedAt:           now,
	})
	require.NoError(t, createErr)
	require.Empty(t, cmp.Diff(domainagentauth.Registration{
		ID:                  registrationID,
		RegistrationType:    domainagentauth.RegistrationTypeServiceAuth,
		Status:              domainagentauth.RegistrationStatusPending,
		LoginHint:           "billy@example.com",
		ClaimTokenHash:      "claim-token-hash",
		ClaimTokenExpiresAt: now.Add(24 * time.Hour),
		ClientIP:            "203.0.113.10",
		ClientUserAgent:     "test-agent/1.0",
		CreatedAt:           now,
	}, created))

	fetchedByHash, fetchErr := repo.GetRegistrationByClaimTokenHash(ctx, domainagentauth.Registration{ClaimTokenHash: "claim-token-hash"})
	require.NoError(t, fetchErr)
	require.Empty(t, cmp.Diff(created, fetchedByHash))

	fetchedByID, fetchByIDErr := repo.GetRegistrationByID(ctx, domainagentauth.Registration{ID: registrationID})
	require.NoError(t, fetchByIDErr)
	require.Empty(t, cmp.Diff(created, fetchedByID))

	_, missingErr := repo.GetRegistrationByID(ctx, domainagentauth.Registration{ID: missingID})
	require.ErrorIs(t, missingErr, domainagentauth.ErrRegistrationNotFound)

	_, missingHashErr := repo.GetRegistrationByClaimTokenHash(ctx, domainagentauth.Registration{ClaimTokenHash: "nope"})
	require.ErrorIs(t, missingHashErr, domainagentauth.ErrRegistrationNotFound)

	claimedAt := now.Add(time.Minute)
	claimed, claimErr := repo.ClaimRegistration(ctx, domainagentauth.Registration{
		ID:              registrationID,
		ClaimedAt:       &claimedAt,
		ClaimedByUserID: userID,
	})
	require.NoError(t, claimErr)
	require.Empty(t, cmp.Diff(domainagentauth.Registration{
		ID:                  registrationID,
		RegistrationType:    domainagentauth.RegistrationTypeServiceAuth,
		Status:              domainagentauth.RegistrationStatusClaimed,
		LoginHint:           "billy@example.com",
		ClaimTokenHash:      "claim-token-hash",
		ClaimTokenExpiresAt: now.Add(24 * time.Hour),
		ClientIP:            "203.0.113.10",
		ClientUserAgent:     "test-agent/1.0",
		ClaimedByUserID:     userID,
		ClaimedAt:           &claimedAt,
		CreatedAt:           now,
	}, claimed))

	_, doubleClaimErr := repo.ClaimRegistration(ctx, domainagentauth.Registration{
		ID:              registrationID,
		ClaimedAt:       &claimedAt,
		ClaimedByUserID: userID,
	})
	require.ErrorIs(t, doubleClaimErr, domainagentauth.ErrClaimAlreadyInFlight)

	issuedAt := now.Add(2 * time.Minute)
	credentialAPIKey := domainapikey.APIKey{
		ID:        credentialAPIKeyID,
		UserID:    userID,
		Name:      " Agent registration ",
		TokenHash: "agent-api-key-hash",
		Prefix:    "cik_agent123",
		CreatedAt: now,
	}
	issued, issueErr := repo.IssueCredential(ctx, domainagentauth.Registration{
		ID:                 registrationID,
		CredentialIssuedAt: &issuedAt,
	}, credentialAPIKey)
	require.NoError(t, issueErr)
	require.Empty(t, cmp.Diff(domainagentauth.Registration{
		ID:                  registrationID,
		RegistrationType:    domainagentauth.RegistrationTypeServiceAuth,
		Status:              domainagentauth.RegistrationStatusIssued,
		LoginHint:           "billy@example.com",
		ClaimTokenHash:      "claim-token-hash",
		ClaimTokenExpiresAt: now.Add(24 * time.Hour),
		ClientIP:            "203.0.113.10",
		ClientUserAgent:     "test-agent/1.0",
		ClaimedByUserID:     userID,
		ClaimedAt:           &claimedAt,
		CredentialIssuedAt:  &issuedAt,
		APIKeyID:            credentialAPIKeyID,
		CreatedAt:           now,
	}, issued))

	storedKey, storedKeyErr := queries.GetAPIKeyByTokenHash(ctx, "agent-api-key-hash")
	require.NoError(t, storedKeyErr)
	require.Empty(t, cmp.Diff(sqlc.ApiKey{
		ID:        pgtypeUUID(credentialAPIKeyID),
		UserID:    pgtypeUUID(userID),
		Name:      "Agent registration",
		TokenHash: "agent-api-key-hash",
		Prefix:    "cik_agent123",
		CreatedAt: pgtypeTimestamptz(now),
		RevokedAt: pgtype.Timestamptz{},
	}, storedKey))

	_, doubleIssueErr := repo.IssueCredential(ctx, domainagentauth.Registration{
		ID:                 registrationID,
		CredentialIssuedAt: &issuedAt,
	}, domainapikey.APIKey{
		ID:        coveringAPIKeyID,
		UserID:    userID,
		Name:      "Orphan",
		TokenHash: "orphan-api-key-hash",
		Prefix:    "cik_orphan12",
		CreatedAt: now,
	})
	require.ErrorIs(t, doubleIssueErr, domainagentauth.ErrCredentialIssued)

	_, orphanErr := queries.GetAPIKeyByTokenHash(ctx, "orphan-api-key-hash")
	require.ErrorIs(t, orphanErr, pgx.ErrNoRows)

	polledAt := now.Add(3 * time.Minute)
	polled, pollErr := repo.TouchRegistrationPoll(ctx, domainagentauth.Registration{
		ID:           registrationID,
		LastPolledAt: &polledAt,
	})
	require.NoError(t, pollErr)
	require.Empty(t, cmp.Diff(&polledAt, polled.LastPolledAt))
	require.Equal(t, domainagentauth.RegistrationStatusIssued, polled.Status)
}

func TestAgentAuthRepositoryImplClaimAttemptLifecycleIntegration(t *testing.T) {
	t.Parallel()

	ctx := context.Background()
	pool := testpostgres.NewPool(t)
	repo := NewAgentAuthRepository(sqlc.New(pool), repositorydb.NewPgxTransactor(pool))

	now := time.Date(2026, 9, 26, 15, 0, 0, 0, time.UTC)
	registrationID := uuid.MustParse("019d37b8-7211-7aaa-8aaa-555555555555")
	attemptID := uuid.MustParse("019d37b8-7212-7aaa-8aaa-666666666666")
	reissuedAttemptID := uuid.MustParse("019d37b8-7214-7aaa-8aaa-888888888888")
	missingID := uuid.MustParse("019d37b8-7213-7aaa-8aaa-777777777777")

	_, err := repo.CreateRegistration(ctx, domainagentauth.Registration{
		ID:                  registrationID,
		RegistrationType:    domainagentauth.RegistrationTypeServiceAuth,
		Status:              domainagentauth.RegistrationStatusPending,
		LoginHint:           "billy@example.com",
		ClaimTokenHash:      "claim-attempt-token-hash",
		ClaimTokenExpiresAt: now.Add(24 * time.Hour),
		CreatedAt:           now,
	})
	require.NoError(t, err)

	created, createErr := repo.CreateClaimAttempt(ctx, domainagentauth.ClaimAttempt{
		ID:                    attemptID,
		RegistrationID:        registrationID,
		ClaimAttemptTokenHash: "attempt-token-hash",
		UserCodeHash:          "user-code-hash",
		ExpiresAt:             now.Add(10 * time.Minute),
		CreatedAt:             now,
	})
	require.NoError(t, createErr)
	require.Empty(t, cmp.Diff(domainagentauth.ClaimAttempt{
		ID:                    attemptID,
		RegistrationID:        registrationID,
		ClaimAttemptTokenHash: "attempt-token-hash",
		UserCodeHash:          "user-code-hash",
		ExpiresAt:             now.Add(10 * time.Minute),
		CreatedAt:             now,
	}, created))

	fetched, fetchErr := repo.GetClaimAttemptByTokenHash(ctx, domainagentauth.ClaimAttempt{ClaimAttemptTokenHash: "attempt-token-hash"})
	require.NoError(t, fetchErr)
	require.Empty(t, cmp.Diff(created, fetched))

	latest, latestErr := repo.GetLatestClaimAttemptByRegistration(ctx, domainagentauth.ClaimAttempt{RegistrationID: registrationID})
	require.NoError(t, latestErr)
	require.Empty(t, cmp.Diff(created, latest))

	_, missingLatestErr := repo.GetLatestClaimAttemptByRegistration(ctx, domainagentauth.ClaimAttempt{RegistrationID: missingID})
	require.ErrorIs(t, missingLatestErr, domainagentauth.ErrClaimAttemptNotFound)

	_, missingErr := repo.GetClaimAttemptByTokenHash(ctx, domainagentauth.ClaimAttempt{ClaimAttemptTokenHash: "nope"})
	require.ErrorIs(t, missingErr, domainagentauth.ErrClaimAttemptNotFound)

	guessed, guessErr := repo.ConsumeClaimAttemptGuess(ctx, domainagentauth.ClaimAttempt{ID: attemptID, ClaimAttemptTokenHash: "attempt-token-hash"})
	require.NoError(t, guessErr)
	require.Empty(t, cmp.Diff(created, guessed, cmpopts.IgnoreFields(domainagentauth.ClaimAttempt{}, "FailedAttemptCount")))
	require.Equal(t, 1, guessed.FailedAttemptCount)

	for count := 2; count <= domainagentauth.MaxUserCodeAttempts; count++ {
		consumed, consumeErr := repo.ConsumeClaimAttemptGuess(ctx, domainagentauth.ClaimAttempt{ID: attemptID, ClaimAttemptTokenHash: "attempt-token-hash"})
		require.NoError(t, consumeErr)
		require.Equal(t, count, consumed.FailedAttemptCount)
	}

	_, exhaustedErr := repo.ConsumeClaimAttemptGuess(ctx, domainagentauth.ClaimAttempt{ID: attemptID, ClaimAttemptTokenHash: "attempt-token-hash"})
	require.ErrorIs(t, exhaustedErr, domainagentauth.ErrUserCodeLocked)

	_, missingGuessErr := repo.ConsumeClaimAttemptGuess(ctx, domainagentauth.ClaimAttempt{ID: missingID, ClaimAttemptTokenHash: "nope"})
	require.ErrorIs(t, missingGuessErr, domainagentauth.ErrClaimAttemptNotFound)

	reissuedAt := now.Add(30 * time.Second)
	reissued, reissueErr := repo.CreateClaimAttempt(ctx, domainagentauth.ClaimAttempt{
		ID:                    reissuedAttemptID,
		RegistrationID:        registrationID,
		ClaimAttemptTokenHash: "reissued-attempt-token-hash",
		UserCodeHash:          "reissued-user-code-hash",
		ExpiresAt:             now.Add(11 * time.Minute),
		CreatedAt:             reissuedAt,
	})
	require.NoError(t, reissueErr)

	expireAt := now.Add(time.Minute)
	expired, expireErr := repo.ExpireClaimAttempts(ctx, domainagentauth.ClaimAttempt{
		RegistrationID: registrationID,
		ExpiresAt:      expireAt,
	})
	require.NoError(t, expireErr)
	require.Equal(t, int64(2), expired)

	superseded, supersededErr := repo.GetClaimAttemptByTokenHash(ctx, domainagentauth.ClaimAttempt{ClaimAttemptTokenHash: "attempt-token-hash"})
	require.NoError(t, supersededErr)
	require.Empty(t, cmp.Diff(&expireAt, &superseded.ExpiresAt))
	require.Equal(t, reissued.ID, reissuedAttemptID)

	completedAt := now.Add(2 * time.Minute)
	completed, completeErr := repo.CompleteClaimAttempt(ctx, domainagentauth.ClaimAttempt{
		ID:          reissuedAttemptID,
		CompletedAt: &completedAt,
	})
	require.NoError(t, completeErr)
	require.Empty(t, cmp.Diff(&completedAt, completed.CompletedAt))

	_, doubleCompleteErr := repo.CompleteClaimAttempt(ctx, domainagentauth.ClaimAttempt{
		ID:          reissuedAttemptID,
		CompletedAt: &completedAt,
	})
	require.ErrorIs(t, doubleCompleteErr, domainagentauth.ErrClaimAttemptNotFound)

	_, completedGuessErr := repo.ConsumeClaimAttemptGuess(ctx, domainagentauth.ClaimAttempt{ID: reissuedAttemptID, ClaimAttemptTokenHash: "reissued-attempt-token-hash"})
	require.ErrorIs(t, completedGuessErr, domainagentauth.ErrAlreadyClaimed)
}

func TestAgentAuthRepositoryImplCompleteClaimIntegration(t *testing.T) {
	t.Parallel()

	ctx := context.Background()
	pool := testpostgres.NewPool(t)
	queries := sqlc.New(pool)
	repo := NewAgentAuthRepository(queries, repositorydb.NewPgxTransactor(pool))

	now := time.Date(2026, 9, 26, 18, 0, 0, 0, time.UTC)
	claimerID := uuid.MustParse("019d37b8-7301-7aaa-8aaa-aaaaaaaaaaaa")
	otherUserID := uuid.MustParse("019d37b8-7302-7aaa-8aaa-bbbbbbbbbbbb")
	registrationID := uuid.MustParse("019d37b8-7303-7aaa-8aaa-cccccccccccc")
	contestedRegistrationID := uuid.MustParse("019d37b8-7304-7aaa-8aaa-dddddddddddd")
	attemptID := uuid.MustParse("019d37b8-7305-7aaa-8aaa-eeeeeeeeeeee")
	contestedAttemptID := uuid.MustParse("019d37b8-7306-7aaa-8aaa-ffffffffffff")

	claimers := []struct {
		id    uuid.UUID
		email string
	}{
		{claimerID, "claimer@example.com"},
		{otherUserID, "other@example.com"},
	}
	for _, user := range claimers {
		_, err := pool.Exec(ctx, `INSERT INTO users (id, email, name, avatar_url, created_at, updated_at) VALUES ($1,$2,$3,'',$4,$4)`,
			user.id, user.email, "Claim User", now)
		require.NoError(t, err)
		_, err = pool.Exec(ctx, `INSERT INTO sign_in_identities (id, user_id, provider, subject, email, email_verified, created_at, updated_at) VALUES (gen_random_uuid(), $1, 'google', $2, $3, true, $4, $4)`,
			user.id, "test:"+user.email, user.email, now)
		require.NoError(t, err)
	}

	registrations := []struct {
		id             uuid.UUID
		claimTokenHash string
	}{
		{registrationID, "complete-claim-token-hash"},
		{contestedRegistrationID, "contested-claim-token-hash"},
	}
	for _, registration := range registrations {
		_, err := repo.CreateRegistration(ctx, domainagentauth.Registration{
			ID:                  registration.id,
			RegistrationType:    domainagentauth.RegistrationTypeServiceAuth,
			Status:              domainagentauth.RegistrationStatusPending,
			LoginHint:           "billy@example.com",
			ClaimTokenHash:      registration.claimTokenHash,
			ClaimTokenExpiresAt: now.Add(24 * time.Hour),
			CreatedAt:           now,
		})
		require.NoError(t, err)
	}

	attempts := []struct {
		id             uuid.UUID
		registrationID uuid.UUID
		tokenHash      string
	}{
		{attemptID, registrationID, "complete-claim-attempt-hash"},
		{contestedAttemptID, contestedRegistrationID, "contested-claim-attempt-hash"},
	}
	for _, attempt := range attempts {
		_, err := repo.CreateClaimAttempt(ctx, domainagentauth.ClaimAttempt{
			ID:                    attempt.id,
			RegistrationID:        attempt.registrationID,
			ClaimAttemptTokenHash: attempt.tokenHash,
			UserCodeHash:          "user-code-hash",
			ExpiresAt:             now.Add(10 * time.Minute),
			CreatedAt:             now,
		})
		require.NoError(t, err)
	}

	contestedClaimedAt := now.Add(time.Second)
	_, claimErr := repo.ClaimRegistration(ctx, domainagentauth.Registration{
		ID:              contestedRegistrationID,
		ClaimedAt:       &contestedClaimedAt,
		ClaimedByUserID: otherUserID,
	})
	require.NoError(t, claimErr)

	completedAt := now.Add(time.Minute)
	_, contestedErr := repo.CompleteClaim(ctx, domainagentauth.ClaimAttempt{ID: contestedAttemptID, CompletedAt: &completedAt}, domainagentauth.Registration{
		ID:              contestedRegistrationID,
		ClaimedAt:       &completedAt,
		ClaimedByUserID: claimerID,
	})
	require.ErrorIs(t, contestedErr, domainagentauth.ErrClaimAlreadyInFlight)

	rolledBack, rollbackErr := repo.GetClaimAttemptByTokenHash(ctx, domainagentauth.ClaimAttempt{ClaimAttemptTokenHash: "contested-claim-attempt-hash"})
	require.NoError(t, rollbackErr)
	require.Nil(t, rolledBack.CompletedAt)

	claimed, completeErr := repo.CompleteClaim(ctx, domainagentauth.ClaimAttempt{ID: attemptID, CompletedAt: &completedAt}, domainagentauth.Registration{
		ID:              registrationID,
		ClaimedAt:       &completedAt,
		ClaimedByUserID: claimerID,
	})
	require.NoError(t, completeErr)
	require.Empty(t, cmp.Diff(domainagentauth.Registration{
		ID:                  registrationID,
		RegistrationType:    domainagentauth.RegistrationTypeServiceAuth,
		Status:              domainagentauth.RegistrationStatusClaimed,
		LoginHint:           "billy@example.com",
		ClaimTokenHash:      "complete-claim-token-hash",
		ClaimTokenExpiresAt: now.Add(24 * time.Hour),
		ClaimedByUserID:     claimerID,
		ClaimedAt:           &completedAt,
		CreatedAt:           now,
	}, claimed))

	completedAttempt, attemptErr := repo.GetClaimAttemptByTokenHash(ctx, domainagentauth.ClaimAttempt{ClaimAttemptTokenHash: "complete-claim-attempt-hash"})
	require.NoError(t, attemptErr)
	require.Empty(t, cmp.Diff(&completedAt, completedAttempt.CompletedAt))

	_, repeatErr := repo.CompleteClaim(ctx, domainagentauth.ClaimAttempt{ID: attemptID, CompletedAt: &completedAt}, domainagentauth.Registration{
		ID:              registrationID,
		ClaimedAt:       &completedAt,
		ClaimedByUserID: claimerID,
	})
	require.ErrorIs(t, repeatErr, domainagentauth.ErrAlreadyClaimed)
}

func TestAgentAuthRepositoryImplReplaceClaimAttemptIntegration(t *testing.T) {
	t.Parallel()

	ctx := context.Background()
	pool := testpostgres.NewPool(t)
	queries := sqlc.New(pool)
	repo := NewAgentAuthRepository(queries, repositorydb.NewPgxTransactor(pool))

	now := time.Date(2026, 9, 26, 19, 0, 0, 0, time.UTC)
	registrationID := uuid.MustParse("019d37b8-7401-7aaa-8aaa-111111111111")
	firstAttemptID := uuid.MustParse("019d37b8-7402-7aaa-8aaa-222222222222")
	secondAttemptID := uuid.MustParse("019d37b8-7403-7aaa-8aaa-333333333333")
	concurrentAttemptIDs := []uuid.UUID{
		uuid.MustParse("019d37b8-7404-7aaa-8aaa-444444444444"),
		uuid.MustParse("019d37b8-7405-7aaa-8aaa-555555555555"),
	}

	_, err := repo.CreateRegistration(ctx, domainagentauth.Registration{
		ID:                  registrationID,
		RegistrationType:    domainagentauth.RegistrationTypeServiceAuth,
		Status:              domainagentauth.RegistrationStatusPending,
		LoginHint:           "billy@example.com",
		ClaimTokenHash:      "replace-claim-token-hash",
		ClaimTokenExpiresAt: now.Add(24 * time.Hour),
		CreatedAt:           now,
	})
	require.NoError(t, err)

	_, firstErr := repo.CreateClaimAttempt(ctx, domainagentauth.ClaimAttempt{
		ID:                    firstAttemptID,
		RegistrationID:        registrationID,
		ClaimAttemptTokenHash: "first-attempt-hash",
		UserCodeHash:          "first-code-hash",
		ExpiresAt:             now.Add(10 * time.Minute),
		CreatedAt:             now,
	})
	require.NoError(t, firstErr)

	secondAt := now.Add(time.Minute)
	replaced, replaceErr := repo.ReplaceClaimAttempt(ctx, domainagentauth.Registration{ID: registrationID}, domainagentauth.ClaimAttempt{
		ID:                    secondAttemptID,
		RegistrationID:        registrationID,
		ClaimAttemptTokenHash: "second-attempt-hash",
		UserCodeHash:          "second-code-hash",
		ExpiresAt:             secondAt.Add(10 * time.Minute),
		CreatedAt:             secondAt,
	})
	require.NoError(t, replaceErr)
	require.Equal(t, secondAttemptID, replaced.ID)

	superseded, supersededErr := repo.GetClaimAttemptByTokenHash(ctx, domainagentauth.ClaimAttempt{ClaimAttemptTokenHash: "first-attempt-hash"})
	require.NoError(t, supersededErr)
	require.Empty(t, cmp.Diff(&secondAt, &superseded.ExpiresAt))

	_, missingReplaceErr := repo.ReplaceClaimAttempt(ctx, domainagentauth.Registration{ID: uuid.MustParse("019d37b8-7406-7aaa-8aaa-666666666666")}, domainagentauth.ClaimAttempt{
		ID:                    uuid.MustParse("019d37b8-7407-7aaa-8aaa-777777777777"),
		RegistrationID:        uuid.MustParse("019d37b8-7406-7aaa-8aaa-666666666666"),
		ClaimAttemptTokenHash: "orphan-attempt-hash",
		UserCodeHash:          "orphan-code-hash",
		ExpiresAt:             now.Add(10 * time.Minute),
		CreatedAt:             now,
	})
	require.ErrorIs(t, missingReplaceErr, domainagentauth.ErrRegistrationNotFound)

	concurrentAt := now.Add(2 * time.Minute)
	var waitGroup sync.WaitGroup
	for _, attemptID := range concurrentAttemptIDs {
		waitGroup.Add(1)
		go func(id uuid.UUID) {
			defer waitGroup.Done()

			_, _ = repo.ReplaceClaimAttempt(context.Background(), domainagentauth.Registration{ID: registrationID}, domainagentauth.ClaimAttempt{
				ID:                    id,
				RegistrationID:        registrationID,
				ClaimAttemptTokenHash: "concurrent-attempt-hash-" + id.String(),
				UserCodeHash:          "concurrent-code-hash",
				ExpiresAt:             concurrentAt.Add(10 * time.Minute),
				CreatedAt:             concurrentAt,
			})
		}(attemptID)
	}
	waitGroup.Wait()

	var live int
	require.NoError(t, pool.QueryRow(ctx, `SELECT count(*) FROM agent_claim_attempts WHERE registration_id = $1 AND completed_at IS NULL AND expires_at > $2`,
		registrationID, concurrentAt.Add(time.Minute)).Scan(&live))
	require.Equal(t, 1, live)
}
