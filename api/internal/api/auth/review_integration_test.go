//go:build integration

package auth_test

import (
	"context"
	"fmt"
	"io"
	"net/http"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"
	"github.com/pl3lee/chipin/api/internal/api/apitest"
	authapi "github.com/pl3lee/chipin/api/internal/api/auth"
	meapi "github.com/pl3lee/chipin/api/internal/api/me"
	sharedapi "github.com/pl3lee/chipin/api/internal/api/shared"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	repositorydb "github.com/pl3lee/chipin/api/internal/repository/db"
	sqlc "github.com/pl3lee/chipin/api/internal/repository/db/sqlc"
	reviewaccountrepo "github.com/pl3lee/chipin/api/internal/repository/reviewaccount"
	"github.com/pl3lee/chipin/api/internal/seed"
	"github.com/stretchr/testify/require"
	"golang.org/x/crypto/bcrypt"
)

const (
	reviewITEmail    = "app-review@example.com"
	reviewITPassword = "review password for the integration test"
)

func reviewAccountHash(t *testing.T) string {
	t.Helper()

	hash, err := bcrypt.GenerateFromPassword([]byte(reviewITPassword), 12)
	require.NoError(t, err)

	return string(hash)
}

func newReviewServer(t *testing.T) *apitest.Server {
	t.Helper()

	return apitest.NewServer(t, apitest.WithReviewAccount(reviewITEmail, reviewAccountHash(t)))
}

func ensureReviewPerson(t *testing.T, server *apitest.Server) domainuser.User {
	t.Helper()

	pool := server.Pool()
	person, err := reviewaccountrepo.NewReviewAccountRepository(sqlc.New(pool), repositorydb.NewPgxTransactor(pool)).EnsurePerson(context.Background(), reviewaccountrepo.EnsureInput{
		Email:           reviewITEmail,
		Name:            seed.ReviewPersonName,
		DefaultCurrency: domainuser.DefaultCurrency,
		Now:             time.Now().UTC(),
	})
	require.NoError(t, err)

	return person
}

func signInReview(t *testing.T, server *apitest.Server, email string, password string) (*http.Response, authapi.ReviewSessionResponseBody, sharedapi.ErrorModel) {
	t.Helper()

	var success authapi.ReviewSessionResponseBody
	resp := server.RequestJSON(t, nil, http.MethodPost, "/v1/auth/review/session", authapi.ReviewSessionRequestBody{
		Email: email, Password: password,
	}, &success)

	return resp, success, sharedapi.ErrorModel{}
}

func TestReviewSignIn_Answers404WhenTheServerHasNoReviewAccount(t *testing.T) {
	t.Parallel()

	server := apitest.NewServer(t)

	var body sharedapi.ErrorModel
	resp := server.RequestJSON(t, nil, http.MethodPost, "/v1/auth/review/session", authapi.ReviewSessionRequestBody{
		Email: reviewITEmail, Password: reviewITPassword,
	}, &body)
	require.Equal(t, http.StatusNotFound, resp.StatusCode)
	require.Empty(t, cmp.Diff(sharedapi.ErrorModel{
		Status: http.StatusNotFound, Title: "Not Found", Detail: "not found", Key: sharedapi.ErrorKeyNotFound,
	}, body))
}

func TestReviewSignIn_RefusesAWrongEmailAndAWrongPasswordTheSameWay(t *testing.T) {
	t.Parallel()

	server := newReviewServer(t)

	expected := sharedapi.ErrorModel{
		Status: http.StatusUnauthorized,
		Title:  "Unauthorized",
		Detail: "invalid email or password",
		Key:    sharedapi.ErrorKeyInvalidCredentials,
	}

	var wrongEmail sharedapi.ErrorModel
	resp := server.RequestJSON(t, nil, http.MethodPost, "/v1/auth/review/session", authapi.ReviewSessionRequestBody{
		Email: "someone-else@example.com", Password: reviewITPassword,
	}, &wrongEmail)
	require.Equal(t, http.StatusUnauthorized, resp.StatusCode)
	require.Empty(t, cmp.Diff(expected, wrongEmail))

	var wrongPassword sharedapi.ErrorModel
	resp = server.RequestJSON(t, nil, http.MethodPost, "/v1/auth/review/session", authapi.ReviewSessionRequestBody{
		Email: reviewITEmail, Password: "not the password",
	}, &wrongPassword)
	require.Equal(t, http.StatusUnauthorized, resp.StatusCode)
	require.Empty(t, cmp.Diff(expected, wrongPassword))

	var noPerson sharedapi.ErrorModel
	resp = server.RequestJSON(t, nil, http.MethodPost, "/v1/auth/review/session", authapi.ReviewSessionRequestBody{
		Email: reviewITEmail, Password: reviewITPassword,
	}, &noPerson)
	require.Equal(t, http.StatusUnauthorized, resp.StatusCode)
	require.Empty(t, cmp.Diff(expected, noPerson))

	var count int
	require.NoError(t, server.Pool().QueryRow(context.Background(), "SELECT count(*) FROM users WHERE email = $1", reviewITEmail).Scan(&count))
	require.Zero(t, count)
}

func TestReviewSignIn_SignsTheReviewPersonIn(t *testing.T) {
	t.Parallel()

	server := newReviewServer(t)
	person := ensureReviewPerson(t, server)
	email := reviewITEmail

	var body authapi.ReviewSessionResponseBody
	resp := server.RequestJSON(t, nil, http.MethodPost, "/v1/auth/review/session", authapi.ReviewSessionRequestBody{
		Email: reviewITEmail, Password: reviewITPassword,
	}, &body)
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.NotEmpty(t, body.SessionToken)

	var me meapi.MeResponseBody
	resp = server.RequestJSON(t, nil, http.MethodGet, "/v1/me", nil, &me, apitest.WithHeader("Authorization", "Bearer "+body.SessionToken))
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.Empty(t, cmp.Diff(meapi.MeResponseBody{
		ID:              person.ID.String(),
		Name:            seed.ReviewPersonName,
		Email:           &email,
		DefaultCurrency: domainuser.DefaultCurrency,
	}, me))
}

func TestReviewSignIn_StopsAfterTenFailedAttempts(t *testing.T) {
	t.Parallel()

	server := newReviewServer(t)
	ensureReviewPerson(t, server)

	for attempt := 1; attempt <= 10; attempt++ {
		var body sharedapi.ErrorModel
		resp := server.RequestJSON(t, nil, http.MethodPost, "/v1/auth/review/session", authapi.ReviewSessionRequestBody{
			Email: reviewITEmail, Password: "wrong password",
		}, &body)
		require.Equal(t, http.StatusUnauthorized, resp.StatusCode, "attempt %d", attempt)
	}

	var limited sharedapi.ErrorModel
	resp := server.RequestJSON(t, nil, http.MethodPost, "/v1/auth/review/session", authapi.ReviewSessionRequestBody{
		Email: reviewITEmail, Password: reviewITPassword,
	}, &limited)
	require.Equal(t, http.StatusTooManyRequests, resp.StatusCode)
	require.Empty(t, cmp.Diff(sharedapi.ErrorModel{
		Status: http.StatusTooManyRequests,
		Title:  "Too Many Requests",
		Detail: "too many sign-in attempts",
		Key:    sharedapi.ErrorKeyTooManyAttempts,
	}, limited))

	server.AdvanceRedis(15*time.Minute + time.Second)

	var body authapi.ReviewSessionResponseBody
	resp = server.RequestJSON(t, nil, http.MethodPost, "/v1/auth/review/session", authapi.ReviewSessionRequestBody{
		Email: reviewITEmail, Password: reviewITPassword,
	}, &body)
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.NotEmpty(t, body.SessionToken)
}

func TestReviewSignIn_AParallelBurstOfWrongPasswordsStopsAtTheWindow(t *testing.T) {
	t.Parallel()

	server := newReviewServer(t)
	ensureReviewPerson(t, server)

	const (
		attempts = 50
		window   = 10
	)
	statuses := make([]int, attempts)
	var wait sync.WaitGroup
	for i := range attempts {
		wait.Add(1)
		go func() {
			defer wait.Done()

			body := strings.NewReader(fmt.Sprintf(`{"email":%q,"password":"wrong password"}`, reviewITEmail))
			resp, err := http.Post(server.URL()+"/v1/auth/review/session", "application/json", body)
			if err != nil {
				statuses[i] = 0
				return
			}
			defer func() { _ = resp.Body.Close() }()
			_, _ = io.Copy(io.Discard, resp.Body)
			statuses[i] = resp.StatusCode
		}()
	}
	wait.Wait()

	unauthorized, limited := 0, 0
	for _, status := range statuses {
		switch status {
		case http.StatusUnauthorized:
			unauthorized++
		case http.StatusTooManyRequests:
			limited++
		}
	}
	require.Equal(t, window, unauthorized)
	require.Equal(t, attempts-window, limited)
	require.Positive(t, server.RedisTTL("review_sign_in:failures"))
}

func TestReviewSignIn_RefusesAPasswordLongerThanBcryptReads(t *testing.T) {
	t.Parallel()

	longPassword := strings.Repeat("a", 72) + " and then some"
	hash, err := bcrypt.GenerateFromPassword([]byte(longPassword[:72]), 12)
	require.NoError(t, err)

	server := apitest.NewServer(t, apitest.WithReviewAccount(reviewITEmail, string(hash)))
	ensureReviewPerson(t, server)

	var body sharedapi.ErrorModel
	resp := server.RequestJSON(t, nil, http.MethodPost, "/v1/auth/review/session", authapi.ReviewSessionRequestBody{
		Email: reviewITEmail, Password: longPassword,
	}, &body)
	require.Equal(t, http.StatusUnauthorized, resp.StatusCode)
	require.Empty(t, cmp.Diff(sharedapi.ErrorModel{
		Status: http.StatusUnauthorized, Title: "Unauthorized", Detail: "invalid email or password", Key: sharedapi.ErrorKeyInvalidCredentials,
	}, body))
}

func TestReviewSignIn_RefusesWhenTheAttemptCounterIsDown(t *testing.T) {
	t.Parallel()

	server := newReviewServer(t)
	ensureReviewPerson(t, server)
	server.StopRedis()

	var body sharedapi.ErrorModel
	resp := server.RequestJSON(t, nil, http.MethodPost, "/v1/auth/review/session", authapi.ReviewSessionRequestBody{
		Email: reviewITEmail, Password: reviewITPassword,
	}, &body)
	require.Equal(t, http.StatusInternalServerError, resp.StatusCode)
	require.Empty(t, cmp.Diff(sharedapi.ErrorModel{
		Status: http.StatusInternalServerError,
		Title:  "Internal Server Error",
		Detail: "Internal Server Error",
		Key:    sharedapi.ErrorKeyInternalError,
	}, body))
}

func TestReviewSignIn_RefusesAfterThePersonDeletedTheirAccount(t *testing.T) {
	t.Parallel()

	server := newReviewServer(t)
	person := ensureReviewPerson(t, server)

	var session authapi.ReviewSessionResponseBody
	resp := server.RequestJSON(t, nil, http.MethodPost, "/v1/auth/review/session", authapi.ReviewSessionRequestBody{
		Email: reviewITEmail, Password: reviewITPassword,
	}, &session)
	require.Equal(t, http.StatusOK, resp.StatusCode)

	resp = server.RequestJSON(t, nil, http.MethodDelete, "/v1/me", meapi.DeleteMeRequestBody{Confirm: "DELETE"}, nil,
		apitest.WithHeader("Authorization", "Bearer "+session.SessionToken))
	require.Equal(t, http.StatusNoContent, resp.StatusCode)

	var body sharedapi.ErrorModel
	resp = server.RequestJSON(t, nil, http.MethodPost, "/v1/auth/review/session", authapi.ReviewSessionRequestBody{
		Email: reviewITEmail, Password: reviewITPassword,
	}, &body)
	require.Equal(t, http.StatusUnauthorized, resp.StatusCode)
	require.Empty(t, cmp.Diff(sharedapi.ErrorModel{
		Status: http.StatusUnauthorized, Title: "Unauthorized", Detail: "invalid email or password", Key: sharedapi.ErrorKeyInvalidCredentials,
	}, body))

	replacement := ensureReviewPerson(t, server)
	require.NotEqual(t, person.ID, replacement.ID)
	require.Equal(t, reviewITEmail, replacement.Email)
}

// googlePerson signs a person in through the Google test route.
func googlePerson(t *testing.T, server *apitest.Server, email string) apitest.TestSessionResponseBody {
	t.Helper()

	var body apitest.TestSessionResponseBody
	resp := server.RequestJSON(t, nil, http.MethodPost, "/test/auth/session", map[string]string{
		"email": email,
		"name":  "Someone Else",
	}, &body, apitest.WithHeader("X-Test-Auth-Secret", apitest.IntegrationSecret))
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.NotEmpty(t, body.SessionToken)

	return body
}

func TestGoogleSignIn_DoesNotClaimTheReviewPerson(t *testing.T) {
	t.Parallel()

	server := newReviewServer(t)
	person := ensureReviewPerson(t, server)
	other := googlePerson(t, server, reviewITEmail)
	require.NotEqual(t, person.ID.String(), other.UserID)

	var me meapi.MeResponseBody
	resp := server.RequestJSON(t, nil, http.MethodGet, "/v1/me", nil, &me, apitest.WithHeader("Authorization", "Bearer "+other.SessionToken))
	require.Equal(t, http.StatusOK, resp.StatusCode)

	require.Nil(t, me.Email)

	var body authapi.ReviewSessionResponseBody
	resp = server.RequestJSON(t, nil, http.MethodPost, "/v1/auth/review/session", authapi.ReviewSessionRequestBody{
		Email: reviewITEmail, Password: reviewITPassword,
	}, &body)
	require.Equal(t, http.StatusOK, resp.StatusCode)

	var reviewMe meapi.MeResponseBody
	resp = server.RequestJSON(t, nil, http.MethodGet, "/v1/me", nil, &reviewMe, apitest.WithHeader("Authorization", "Bearer "+body.SessionToken))
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.Equal(t, person.ID.String(), reviewMe.ID)
}
