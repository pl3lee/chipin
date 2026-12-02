package auth

import (
	"context"
	"strings"

	"github.com/google/uuid"
	sharedapi "github.com/pl3lee/chipin/api/internal/api/shared"
	domainidentity "github.com/pl3lee/chipin/api/internal/domain/identity"
	signinmethodservice "github.com/pl3lee/chipin/api/internal/service/signinmethod"
)

// TestSignInIdentityRequestBody adds a provider identity to an existing person
// without a provider round trip. Only a test server has this route: the
// end-to-end suites cannot complete a real Google or Apple consent screen.
type TestSignInIdentityRequestBody struct {
	UserID       string `json:"user_id"`
	Provider     string `json:"provider"`
	Subject      string `json:"subject"`
	Email        string `json:"email,omitempty"`
	ClientID     string `json:"client_id,omitempty"`
	RefreshToken string `json:"refresh_token,omitempty"`
}

type TestSignInIdentityInput struct {
	XTestAuthSecret string `header:"X-Test-Auth-Secret"`
	Body            TestSignInIdentityRequestBody
}

type TestSignInIdentityOutput struct{}

func (h Handler) testSignInIdentity(ctx context.Context, input *TestSignInIdentityInput) (*TestSignInIdentityOutput, error) {
	if h.config.AppEnv != "test" {
		return nil, sharedapi.NotFound(sharedapi.ErrorKeyNotFound, "not found")
	}
	if h.config.E2EAuthSecret == "" || input.XTestAuthSecret != h.config.E2EAuthSecret {
		return nil, sharedapi.Unauthorized(sharedapi.ErrorKeyInvalidCredentials, "unauthorized")
	}

	userID, err := uuid.Parse(strings.TrimSpace(input.Body.UserID))
	if err != nil {
		return nil, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, "user_id must be a person id")
	}

	email := strings.TrimSpace(strings.ToLower(input.Body.Email))
	if _, err := h.signInMethods.Connect(ctx, signinmethodservice.ConnectInput{
		UserID: userID,
		Identity: domainidentity.Identity{
			ClientID:           strings.TrimSpace(input.Body.ClientID),
			Email:              email,
			EmailAuthoritative: email != "",
			EmailVerified:      email != "",
			// A relay address stays recorded as private, the way a finished
			// Apple connect records it, so the suite sees the same words a
			// person would.
			IsPrivateEmail: domainidentity.IsPrivateRelayEmail(email),
			Provider:       domainidentity.Provider(strings.TrimSpace(input.Body.Provider)),
			RefreshToken:   strings.TrimSpace(input.Body.RefreshToken),
			Subject:        strings.TrimSpace(input.Body.Subject),
		},
	}); err != nil {
		return nil, signInMethodError(ctx, err)
	}

	return &TestSignInIdentityOutput{}, nil
}
