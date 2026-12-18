//go:build integration

package auth_test

import (
	"context"
	"net/http"
	"sync"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	repositorydb "github.com/pl3lee/chipin/api/internal/repository/db"
	sqlc "github.com/pl3lee/chipin/api/internal/repository/db/sqlc"
	reviewaccountrepo "github.com/pl3lee/chipin/api/internal/repository/reviewaccount"
	"github.com/pl3lee/chipin/api/internal/seed"
	"github.com/pl3lee/chipin/api/internal/transport/httpapi/apitest"
	authapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/auth"
	meapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/me"
	sharedapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/shared"
	"github.com/stretchr/testify/require"
)

const (
	reviewITEmail = "app-review@example.com"
	reviewITCode  = "424242"
)

type reviewMail struct {
	mu    sync.Mutex
	sends int
}

func (m *reviewMail) SendSignInCode(context.Context, string, string) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.sends++
	return nil
}
func (m *reviewMail) count() int { m.mu.Lock(); defer m.mu.Unlock(); return m.sends }

func newReviewServer(t *testing.T, includeReview bool) (*apitest.Server, *reviewMail) {
	t.Helper()
	mail := &reviewMail{}
	opts := []apitest.ServerOption{apitest.WithEmailGateway(mail)}
	if includeReview {
		opts = append(opts, apitest.WithReviewAccount(reviewITEmail, reviewITCode))
	}
	return apitest.NewServer(t, opts...), mail
}

func ensureReviewPerson(t *testing.T, server *apitest.Server) domainuser.User {
	t.Helper()
	pool := server.Pool()
	person, err := reviewaccountrepo.NewReviewAccountRepository(sqlc.New(pool), repositorydb.NewPgxTransactor(pool)).EnsurePerson(context.Background(), reviewaccountrepo.EnsureInput{Email: reviewITEmail, Name: seed.ReviewPersonName, DefaultCurrency: domainuser.DefaultCurrency, Now: time.Now().UTC()})
	require.NoError(t, err)
	return person
}

func reviewStart(t *testing.T, server *apitest.Server) *http.Response {
	t.Helper()
	return server.RequestJSON(t, nil, http.MethodPost, "/v1/auth/email/start", authapi.EmailStartRequestBody{Email: reviewITEmail}, nil)
}

func reviewVerify(t *testing.T, server *apitest.Server, code string, out *authapi.EmailVerifyResponseBody) (*http.Response, sharedapi.ErrorModel) {
	t.Helper()
	var failure sharedapi.ErrorModel
	if out == nil {
		resp := server.RequestJSON(t, nil, http.MethodPost, "/v1/auth/email/verify", authapi.EmailVerifyRequestBody{Email: reviewITEmail, Code: code}, &failure)
		return resp, failure
	}
	resp := server.RequestJSON(t, nil, http.MethodPost, "/v1/auth/email/verify", authapi.EmailVerifyRequestBody{Email: reviewITEmail, Code: code}, out)
	return resp, failure
}

func TestReviewSignIn_StartWithTheReviewAddressSendsNoMail(t *testing.T) {
	t.Parallel()
	server, mail := newReviewServer(t, true)
	resp := reviewStart(t, server)
	require.Equal(t, http.StatusNoContent, resp.StatusCode)
	require.Zero(t, mail.count())
}

func TestReviewSignIn_SignsTheReviewPersonIn(t *testing.T) {
	t.Parallel()
	server, _ := newReviewServer(t, true)
	person := ensureReviewPerson(t, server)
	resp := reviewStart(t, server)
	require.Equal(t, http.StatusNoContent, resp.StatusCode)
	var body authapi.EmailVerifyResponseBody
	resp, _ = reviewVerify(t, server, reviewITCode, &body)
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.NotEmpty(t, body.SessionToken)
	var me meapi.MeResponseBody
	resp = server.RequestJSON(t, nil, http.MethodGet, "/v1/me", nil, &me, apitest.WithHeader("Authorization", "Bearer "+body.SessionToken))
	require.Equal(t, http.StatusOK, resp.StatusCode)
	email := reviewITEmail
	require.Empty(t, cmp.Diff(meapi.MeResponseBody{ID: person.ID.String(), Name: seed.ReviewPersonName, Email: &email, DefaultCurrency: domainuser.DefaultCurrency}, me))
}

func TestReviewSignIn_RefusesAWrongCode(t *testing.T) {
	t.Parallel()
	server, _ := newReviewServer(t, true)
	ensureReviewPerson(t, server)
	resp, body := reviewVerify(t, server, "000000", nil)
	require.Equal(t, http.StatusUnauthorized, resp.StatusCode)
	require.Empty(t, cmp.Diff(sharedapi.ErrorModel{Title: "Unauthorized", Status: 401, Detail: "sign-in code is invalid", Key: sharedapi.ErrorKeyInvalidCode}, body))
}

func TestReviewSignIn_StopsAfterTenFailedAttempts(t *testing.T) {
	t.Parallel()
	server, _ := newReviewServer(t, true)
	ensureReviewPerson(t, server)
	for i := 0; i < 10; i++ {
		_, body := reviewVerify(t, server, "000000", nil)
		require.Equal(t, sharedapi.ErrorKeyInvalidCode, body.Key)
	}
	resp, body := reviewVerify(t, server, reviewITCode, nil)
	require.Equal(t, http.StatusTooManyRequests, resp.StatusCode)
	require.Empty(t, cmp.Diff(sharedapi.ErrorModel{Title: "Too Many Requests", Status: 429, Detail: "too many sign-in attempts", Key: sharedapi.ErrorKeyTooManyAttempts}, body))
}

func TestReviewSignIn_WithoutReviewAccountSendsEmail(t *testing.T) {
	t.Parallel()
	server, mail := newReviewServer(t, false)
	resp := reviewStart(t, server)
	require.Equal(t, http.StatusNoContent, resp.StatusCode)
	require.Equal(t, 1, mail.count())
}
