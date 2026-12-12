package auth_test

import (
	"net/http"
	"testing"

	"github.com/danielgtaylor/huma/v2"
	"github.com/google/go-cmp/cmp"
	"github.com/pl3lee/chipin/api/internal/api/apitest"
	authapi "github.com/pl3lee/chipin/api/internal/api/auth"
	sharedapi "github.com/pl3lee/chipin/api/internal/api/shared"
	"github.com/pl3lee/chipin/api/internal/config"
	authservice "github.com/pl3lee/chipin/api/internal/service/auth"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"
)

func newReviewHandler(t *testing.T, cfg config.Config, reviewSignIn sharedapi.ReviewSignInService) http.Handler {
	t.Helper()

	return apitest.NewHumaHandler(func(api huma.API) {
		authapi.RegisterRoutesWithConfig(api, cfg, nil, sharedapi.NewAuthServiceMock(t), reviewSignIn, nil)
	})
}

func reviewConfig() config.Config {
	return config.Config{
		ReviewAccountEmail:        "review@example.com",
		ReviewAccountPasswordHash: "test-hash",
	}
}

func TestReviewSessionRoute_IsAbsentWithoutTheReviewAccount(t *testing.T) {
	t.Parallel()

	handler := newReviewHandler(t, config.Config{}, sharedapi.NewReviewSignInServiceMock(t))

	var body sharedapi.ErrorModel
	resp := apitest.DoJSON(t, handler, http.MethodPost, "/v1/auth/review/session", authapi.ReviewSessionRequestBody{
		Email: "review@example.com", Password: "password",
	}, &body)
	require.Equal(t, http.StatusNotFound, resp.StatusCode)
	require.Empty(t, cmp.Diff(sharedapi.ErrorModel{
		Status: http.StatusNotFound,
		Title:  "Not Found",
		Detail: "not found",
		Key:    sharedapi.ErrorKeyNotFound,
	}, body))
}

func TestReviewSessionRoute_AnswersTheOneRefusal(t *testing.T) {
	t.Parallel()

	reviewSignIn := sharedapi.NewReviewSignInServiceMock(t)
	reviewSignIn.EXPECT().Login(mock.Anything, authservice.ReviewSignInInput{
		Email: "review@example.com", Password: "wrong",
	}).Return(authservice.ReviewSignInOutput{}, authservice.ErrReviewSignInInvalidCredentials)

	handler := newReviewHandler(t, reviewConfig(), reviewSignIn)

	var body sharedapi.ErrorModel
	resp := apitest.DoJSON(t, handler, http.MethodPost, "/v1/auth/review/session", authapi.ReviewSessionRequestBody{
		Email: "review@example.com", Password: "wrong",
	}, &body)
	require.Equal(t, http.StatusUnauthorized, resp.StatusCode)
	require.Empty(t, cmp.Diff(sharedapi.ErrorModel{
		Status: http.StatusUnauthorized,
		Title:  "Unauthorized",
		Detail: "invalid email or password",
		Key:    sharedapi.ErrorKeyInvalidCredentials,
	}, body))
}

func TestReviewSessionRoute_AnswersTooManyAttempts(t *testing.T) {
	t.Parallel()

	reviewSignIn := sharedapi.NewReviewSignInServiceMock(t)
	reviewSignIn.EXPECT().Login(mock.Anything, mock.Anything).Return(authservice.ReviewSignInOutput{}, authservice.ErrReviewSignInRateLimited)

	handler := newReviewHandler(t, reviewConfig(), reviewSignIn)

	var body sharedapi.ErrorModel
	resp := apitest.DoJSON(t, handler, http.MethodPost, "/v1/auth/review/session", authapi.ReviewSessionRequestBody{
		Email: "review@example.com", Password: "wrong",
	}, &body)
	require.Equal(t, http.StatusTooManyRequests, resp.StatusCode)
	require.Empty(t, cmp.Diff(sharedapi.ErrorModel{
		Status: http.StatusTooManyRequests,
		Title:  "Too Many Requests",
		Detail: "too many sign-in attempts",
		Key:    sharedapi.ErrorKeyTooManyAttempts,
	}, body))
}

func TestReviewSessionRoute_ReturnsTheSessionToken(t *testing.T) {
	t.Parallel()

	reviewSignIn := sharedapi.NewReviewSignInServiceMock(t)
	reviewSignIn.EXPECT().Login(mock.Anything, mock.Anything).Return(authservice.ReviewSignInOutput{SessionToken: "chs_review"}, nil)

	handler := newReviewHandler(t, reviewConfig(), reviewSignIn)

	var body authapi.ReviewSessionResponseBody
	resp := apitest.DoJSON(t, handler, http.MethodPost, "/v1/auth/review/session", authapi.ReviewSessionRequestBody{
		Email: "review@example.com", Password: "password",
	}, &body)
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.Empty(t, cmp.Diff(authapi.ReviewSessionResponseBody{SessionToken: "chs_review"}, body))
}
