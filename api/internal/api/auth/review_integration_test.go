//go:build integration

package auth_test

import (
	"context"
	"net/http"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"
	"github.com/pl3lee/chipin/api/internal/api/apitest"
	authapi "github.com/pl3lee/chipin/api/internal/api/auth"
	meapi "github.com/pl3lee/chipin/api/internal/api/me"
	sharedapi "github.com/pl3lee/chipin/api/internal/api/shared"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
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

	person, err := reviewaccountrepo.NewReviewAccountRepository(server.Pool()).EnsurePerson(context.Background(), reviewaccountrepo.EnsureInput{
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

	// The refusals never made a person.
	var count int
	require.NoError(t, server.Pool().QueryRow(context.Background(), "SELECT count(*) FROM users WHERE email = $1", reviewITEmail).Scan(&count))
	require.Zero(t, count)
}

func TestReviewSignIn_SignsTheReviewPersonIn(t *testing.T) {
	t.Parallel()

	server := newReviewServer(t)
	person := ensureReviewPerson(t, server)

	var body authapi.ReviewSessionResponseBody
	resp := server.RequestJSON(t, nil, http.MethodPost, "/v1/auth/review/session", authapi.ReviewSessionRequestBody{
		Email: reviewITEmail, Password: reviewITPassword,
	}, &body)
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.NotEmpty(t, body.SessionToken)

	var me meapi.MeResponseBody
	resp = server.RequestJSON(t, nil, http.MethodGet, "/v1/me", nil, &me, apitest.WithHeader("Authorization", "Bearer "+body.SessionToken))
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.Equal(t, person.ID.String(), me.ID)
	require.Equal(t, seed.ReviewPersonName, me.Name)
	require.NotNil(t, me.Email)
	require.Equal(t, reviewITEmail, *me.Email)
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

	// The right password is refused too until the window ends.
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

	// The command makes a new person after a deletion.
	replacement := ensureReviewPerson(t, server)
	require.NotEqual(t, person.ID, replacement.ID)
	require.Equal(t, reviewITEmail, replacement.Email)
}

// googlePerson signs a person in through the Google test route. Unlike
// NewAuthenticatedClient it does not expect the address to be kept, which is
// the point of the review address being taken.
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
	// The address belongs to the review person, so the new Google person keeps
	// none of it: no link, no claim.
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
