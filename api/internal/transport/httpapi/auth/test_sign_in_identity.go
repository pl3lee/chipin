package auth

import (
	"context"
	"strings"

	"github.com/google/uuid"
	domainidentity "github.com/pl3lee/chipin/api/internal/domain/identity"
	signinmethodservice "github.com/pl3lee/chipin/api/internal/service/signinmethod"
	sharedapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/shared"
)

// TestSignInIdentityRequestBody backs two hidden test-only routes: one adds an
// identity, the other mints the code a finished connect would leave. No suite can
// complete a real Google or Apple consent screen.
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
	if err := h.testAuthSecret(input.XTestAuthSecret); err != nil {
		return nil, err
	}

	userID, identity, err := testIdentity(input.Body)
	if err != nil {
		return nil, err
	}

	if _, err := h.signInMethods.Connect(ctx, signinmethodservice.ConnectInput{
		UserID:   userID,
		Identity: identity,
	}); err != nil {
		return nil, signInMethodError(ctx, err)
	}

	return &TestSignInIdentityOutput{}, nil
}

type TestConnectGrantResponseBody struct {
	Code string `json:"code"`
}

type TestConnectGrantOutput struct {
	Body TestConnectGrantResponseBody
}

func (h Handler) testConnectGrant(ctx context.Context, input *TestSignInIdentityInput) (*TestConnectGrantOutput, error) {
	if err := h.testAuthSecret(input.XTestAuthSecret); err != nil {
		return nil, err
	}

	userID, identity, err := testIdentity(input.Body)
	if err != nil {
		return nil, err
	}

	held, err := h.signInMethods.HoldConnect(ctx, signinmethodservice.HoldConnectInput{
		Intent:   domainidentity.ConnectIntent{UserID: userID},
		Identity: identity,
	})
	if err != nil {
		return nil, signInMethodError(ctx, err)
	}

	return &TestConnectGrantOutput{Body: TestConnectGrantResponseBody{Code: held.Code}}, nil
}

func (h Handler) testAuthSecret(given string) error {
	if h.config.AppEnv != "test" || h.config.E2EAuthSecret == "" || given != h.config.E2EAuthSecret {
		return sharedapi.NotFound(sharedapi.ErrorKeyNotFound, "not found")
	}

	return nil
}

func testIdentity(body TestSignInIdentityRequestBody) (uuid.UUID, domainidentity.Identity, error) {
	userID, err := uuid.Parse(strings.TrimSpace(body.UserID))
	if err != nil {
		return uuid.Nil, domainidentity.Identity{}, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, "user_id must be a person id")
	}

	email := strings.TrimSpace(strings.ToLower(body.Email))

	return userID, domainidentity.Identity{
		ClientID:           strings.TrimSpace(body.ClientID),
		Email:              email,
		EmailAuthoritative: email != "",
		EmailVerified:      email != "",
		IsPrivateEmail:     domainidentity.IsPrivateRelayEmail(email),
		Provider:           domainidentity.Provider(strings.TrimSpace(body.Provider)),
		RefreshToken:       strings.TrimSpace(body.RefreshToken),
		Subject:            strings.TrimSpace(body.Subject),
	}, nil
}
