//go:build integration
// +build integration

package appleidentity

import (
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
	domainappleidentity "github.com/pl3lee/chipin/api/internal/domain/appleidentity"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	repositorydb "github.com/pl3lee/chipin/api/internal/repository/db"
	sqlc "github.com/pl3lee/chipin/api/internal/repository/db/sqlc"
	testpostgres "github.com/pl3lee/chipin/api/internal/testutil/postgres"
	"github.com/stretchr/testify/require"
)

var testNow = time.Date(2026, 11, 29, 12, 0, 0, 0, time.UTC)

func newTestRepository(t *testing.T) (*AppleIdentityRepositoryImpl, *pgxpool.Pool) {
	t.Helper()

	pool := testpostgres.NewPool(t)
	queries := sqlc.New(pool)

	return NewAppleIdentityRepository(queries, repositorydb.NewPgxTransactor(pool)), pool
}

func TestAppleIdentityRepositoryCreatesAMember(t *testing.T) {
	t.Parallel()

	repository, _ := newTestRepository(t)

	resolved, err := repository.ResolveAppleAccount(t.Context(), domainappleidentity.ResolveInput{
		Identity: newIdentity("apple-subject", "person@example.com", "refresh-token"),
		NewUser:  newPerson("Ada Lovelace", "person@example.com"),
	})
	require.NoError(t, err)
	require.Empty(t, cmp.Diff(domainappleidentity.Identity{
		ID:             newIdentity("apple-subject", "person@example.com", "refresh-token").ID,
		UserID:         resolved.User.ID,
		Subject:        "apple-subject",
		ClientID:       "app.chipin.web",
		Email:          "person@example.com",
		IsPrivateEmail: false,
		RefreshToken:   "refresh-token",
		CreatedAt:      testNow,
		UpdatedAt:      testNow,
	}, resolved.Identity))
	require.Empty(t, cmp.Diff(domainuser.User{
		ID:              resolved.User.ID,
		GoogleSubject:   "apple:apple-subject",
		Email:           "person@example.com",
		Name:            "Ada Lovelace",
		DefaultCurrency: domainuser.DefaultCurrency,
		CreatedAt:       testNow,
		UpdatedAt:       testNow,
	}, resolved.User))
	require.False(t, resolved.User.IsPlaceholder())
}

func TestAppleIdentityRepositoryLinksAPersonByVerifiedEmail(t *testing.T) {
	t.Parallel()

	repository, pool := newTestRepository(t)
	placeholder := insertPerson(t, pool, domainuser.User{
		ID:        uuid.MustParse("019f77a3-0002-7000-8000-000000000001"),
		Email:     "grandma@example.com",
		Name:      "Grandma",
		CreatedAt: testNow,
		UpdatedAt: testNow,
	})

	resolved, err := repository.ResolveAppleAccount(t.Context(), domainappleidentity.ResolveInput{
		Identity:    newIdentity("apple-subject", "grandma@example.com", "refresh-token"),
		LinkByEmail: true,
		NewUser:     newPerson("", "grandma@example.com"),
	})
	require.NoError(t, err)
	require.Equal(t, placeholder.ID, resolved.User.ID)
	require.Equal(t, "apple:apple-subject", resolved.User.GoogleSubject)
	require.False(t, resolved.User.IsPlaceholder())
	require.Equal(t, resolved.User.ID, resolved.Identity.UserID)
}

func TestAppleIdentityRepositoryLeavesAnUnlinkableAddressAlone(t *testing.T) {
	t.Parallel()

	repository, pool := newTestRepository(t)
	relayAddress := "abc123@privaterelay.appleid.com"
	existing := insertPerson(t, pool, domainuser.User{
		ID:        uuid.MustParse("019f77a3-0002-7000-8000-000000000002"),
		Email:     relayAddress,
		Name:      "Someone Else",
		CreatedAt: testNow,
		UpdatedAt: testNow,
	})

	resolved, err := repository.ResolveAppleAccount(t.Context(), domainappleidentity.ResolveInput{
		Identity: domainappleidentity.Identity{
			ID:             uuid.MustParse("019f77a3-0002-7000-8000-000000000003"),
			Subject:        "apple-subject",
			ClientID:       "app.chipin.mobile",
			Email:          relayAddress,
			IsPrivateEmail: true,
			RefreshToken:   "refresh-token",
			CreatedAt:      testNow,
			UpdatedAt:      testNow,
		},
		LinkByEmail: false,
		NewUser:     newPerson("ChipIn user", relayAddress),
	})
	require.NoError(t, err)
	require.NotEqual(t, existing.ID, resolved.User.ID)
	require.Empty(t, resolved.User.Email)
	require.True(t, resolved.Identity.IsPrivateEmail)
}

func TestAppleIdentityRepositoryKeepsAnExistingAccountPerson(t *testing.T) {
	t.Parallel()

	repository, pool := newTestRepository(t)
	member := insertPerson(t, pool, domainuser.User{
		ID:            uuid.MustParse("019f77a3-0002-7000-8000-000000000004"),
		GoogleSubject: "google-subject",
		Email:         "person@example.com",
		Name:          "Google Name",
		CreatedAt:     testNow,
		UpdatedAt:     testNow,
	})

	resolved, err := repository.ResolveAppleAccount(t.Context(), domainappleidentity.ResolveInput{
		Identity:    newIdentity("apple-subject", "person@example.com", ""),
		LinkByEmail: true,
		NewUser:     newPerson("Apple Name", "person@example.com"),
	})
	require.NoError(t, err)
	require.Equal(t, member.ID, resolved.User.ID)
	require.Equal(t, "google-subject", resolved.User.GoogleSubject)
	require.Equal(t, "Google Name", resolved.User.Name)
}

func TestAppleIdentityRepositoryRefreshesAReturningIdentity(t *testing.T) {
	t.Parallel()

	repository, _ := newTestRepository(t)
	first, err := repository.ResolveAppleAccount(t.Context(), domainappleidentity.ResolveInput{
		Identity: newIdentity("apple-subject", "person@example.com", "first-refresh-token"),
		NewUser:  newPerson("Ada Lovelace", "person@example.com"),
	})
	require.NoError(t, err)

	second, err := repository.ResolveAppleAccount(t.Context(), domainappleidentity.ResolveInput{
		Identity: domainappleidentity.Identity{
			ID:           uuid.MustParse("019f77a3-0002-7000-8000-000000000005"),
			Subject:      "apple-subject",
			ClientID:     "app.chipin.mobile",
			Email:        "person@example.com",
			RefreshToken: "second-refresh-token",
			CreatedAt:    testNow.Add(time.Hour),
			UpdatedAt:    testNow.Add(time.Hour),
		},
		NewUser: newPerson("Ada Lovelace", "person@example.com"),
	})
	require.NoError(t, err)
	require.Equal(t, first.User.ID, second.User.ID)
	require.Equal(t, first.Identity.ID, second.Identity.ID)
	require.Equal(t, "app.chipin.mobile", second.Identity.ClientID)
	require.Equal(t, "second-refresh-token", second.Identity.RefreshToken)

	// Apple does not always hand back a refresh token; the stored one survives.
	third, err := repository.ResolveAppleAccount(t.Context(), domainappleidentity.ResolveInput{
		Identity: domainappleidentity.Identity{
			ID:        uuid.MustParse("019f77a3-0002-7000-8000-000000000006"),
			Subject:   "apple-subject",
			ClientID:  "app.chipin.mobile",
			CreatedAt: testNow.Add(2 * time.Hour),
			UpdatedAt: testNow.Add(2 * time.Hour),
		},
		NewUser: newPerson("Ada Lovelace", "person@example.com"),
	})
	require.NoError(t, err)
	require.Equal(t, "second-refresh-token", third.Identity.RefreshToken)
	require.Equal(t, "person@example.com", third.Identity.Email)
}

func TestAppleIdentityRepositoryFindsAndListsIdentities(t *testing.T) {
	t.Parallel()

	repository, _ := newTestRepository(t)

	_, err := repository.GetUserByAppleSubject(t.Context(), domainappleidentity.Identity{Subject: "unknown-subject"})
	require.ErrorIs(t, err, domainuser.ErrUserNotFound)

	created, err := repository.ResolveAppleAccount(t.Context(), domainappleidentity.ResolveInput{
		Identity: newIdentity("apple-subject", "person@example.com", "refresh-token"),
		NewUser:  newPerson("Ada Lovelace", "person@example.com"),
	})
	require.NoError(t, err)

	found, err := repository.GetUserByAppleSubject(t.Context(), domainappleidentity.Identity{Subject: " apple-subject "})
	require.NoError(t, err)
	require.Equal(t, created.User.ID, found.ID)

	second, err := repository.ResolveAppleAccount(t.Context(), domainappleidentity.ResolveInput{
		Identity: domainappleidentity.Identity{
			ID:           uuid.MustParse("019f77a3-0002-7000-8000-000000000007"),
			Subject:      "second-apple-subject",
			ClientID:     "app.chipin.web",
			Email:        "person@example.com",
			RefreshToken: "second-refresh-token",
			CreatedAt:    testNow.Add(time.Minute),
			UpdatedAt:    testNow.Add(time.Minute),
		},
		LinkByEmail: true,
		NewUser:     newPerson("", "person@example.com"),
	})
	require.NoError(t, err)
	require.Equal(t, created.User.ID, second.User.ID)

	identities, err := repository.ListAppleIdentitiesByUser(t.Context(), domainappleidentity.Identity{UserID: created.User.ID})
	require.NoError(t, err)
	require.Len(t, identities, 2)
	require.Equal(t, []string{"apple-subject", "second-apple-subject"}, []string{identities[0].Subject, identities[1].Subject})
}

func newIdentity(subject string, email string, refreshToken string) domainappleidentity.Identity {
	return domainappleidentity.Identity{
		ID:           uuid.MustParse("019f77a3-0001-7000-8000-000000000001"),
		Subject:      subject,
		ClientID:     "app.chipin.web",
		Email:        email,
		RefreshToken: refreshToken,
		CreatedAt:    testNow,
		UpdatedAt:    testNow,
	}
}

func newPerson(name string, email string) domainuser.User {
	return domainuser.User{
		ID:              uuid.MustParse("019f77a3-0001-7000-8000-0000000000aa"),
		Email:           email,
		Name:            name,
		DefaultCurrency: domainuser.DefaultCurrency,
		CreatedAt:       testNow,
		UpdatedAt:       testNow,
	}
}

func insertPerson(t *testing.T, pool *pgxpool.Pool, person domainuser.User) domainuser.User {
	t.Helper()

	_, err := pool.Exec(t.Context(),
		"INSERT INTO users (id, google_subject, email, name, created_at, updated_at) VALUES ($1, NULLIF($2, ''), NULLIF($3, ''), $4, $5, $6)",
		person.ID, person.GoogleSubject, person.Email, person.Name, person.CreatedAt, person.UpdatedAt,
	)
	require.NoError(t, err)

	return person
}
