package auth

import (
	"context"
	"errors"

	sharedapi "github.com/pl3lee/chipin/api/internal/api/shared"
	authservice "github.com/pl3lee/chipin/api/internal/service/auth"
)

type ReviewSessionRequestBody struct {
	Email    string `json:"email" doc:"The App Review account's email address."`
	Password string `json:"password" doc:"The App Review account's password."`
}

type ReviewSessionInput struct {
	Body ReviewSessionRequestBody
}

type ReviewSessionResponseBody struct {
	SessionToken string `json:"session_token"`
}

type ReviewSessionOutput struct {
	Body ReviewSessionResponseBody
}

// reviewSession signs the App Review account in with its password.
func (h Handler) reviewSession(ctx context.Context, input *ReviewSessionInput) (*ReviewSessionOutput, error) {
	if !h.config.ReviewAccountConfigured() || h.reviewSignIn == nil {
		return nil, sharedapi.NotFound(sharedapi.ErrorKeyNotFound, "not found")
	}

	result, err := h.reviewSignIn.Login(ctx, authservice.ReviewSignInInput{
		Email:    input.Body.Email,
		Password: input.Body.Password,
	})
	switch {
	case err == nil:
	case errors.Is(err, authservice.ErrReviewSignInInvalidCredentials):
		return nil, sharedapi.Unauthorized(sharedapi.ErrorKeyInvalidCredentials, "invalid email or password")
	case errors.Is(err, authservice.ErrReviewSignInRateLimited):
		return nil, sharedapi.TooManyRequests(sharedapi.ErrorKeyTooManyAttempts, "too many sign-in attempts")
	default:
		// A store that cannot answer is not a bad credential.
		return nil, sharedapi.InternalError(ctx, err)
	}

	return &ReviewSessionOutput{Body: ReviewSessionResponseBody{SessionToken: result.SessionToken}}, nil
}
