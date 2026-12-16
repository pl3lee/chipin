package auth

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"net/url"
	"strings"

	"github.com/danielgtaylor/huma/v2"
	serverapi "github.com/pl3lee/chipin/api/internal/api/server"
	sharedapi "github.com/pl3lee/chipin/api/internal/api/shared"
	domainidentity "github.com/pl3lee/chipin/api/internal/domain/identity"
	applegateway "github.com/pl3lee/chipin/api/internal/gateway/apple"
	signinmethodservice "github.com/pl3lee/chipin/api/internal/service/signinmethod"
)

// appStateMaxLength is the app state the mobile sign-in handoff accepts.
const appStateMaxLength = 256

type ListSignInMethodsInput struct {
	Authorization string `header:"Authorization"`
}

type SignInMethodBody struct {
	Provider       string  `json:"provider" enum:"google,apple,email" doc:"The sign-in provider this server offers."`
	Connected      bool    `json:"connected" doc:"Whether the signed-in person already signs in with it."`
	Email          *string `json:"email" doc:"The address the provider proved, when it is connected."`
	IsPrivateEmail bool    `json:"is_private_email" doc:"Apple hid the address, so the client shows it as hidden."`
}

type ListSignInMethodsResponseBody struct {
	Methods []SignInMethodBody `json:"methods"`
}

type ListSignInMethodsOutput struct {
	Body ListSignInMethodsResponseBody
}

type StartSignInMethodConnectRequestBody struct {
	RedirectURI string `json:"redirect_uri,omitempty" doc:"The app redirect the browser sends the result to. The web app omits it."`
	State       string `json:"state,omitempty" doc:"The app state returned with the result."`
}

type StartSignInMethodConnectInput struct {
	Authorization string `header:"Authorization"`
	Provider      string `path:"provider" doc:"The provider to connect: google or apple."`
	Body          StartSignInMethodConnectRequestBody
}

type StartSignInMethodConnectResponseBody struct {
	StartURL string `json:"start_url" doc:"The provider's authorization URL, a path on this server when it does not know its public origin."`
}

type StartSignInMethodConnectOutput struct {
	Body StartSignInMethodConnectResponseBody
}

type AppleSignInMethodConnectRequestBody struct {
	IdentityToken     string `json:"identity_token" doc:"The identity token of the Apple credential."`
	AuthorizationCode string `json:"authorization_code" doc:"The authorization code of the same credential."`
	Nonce             string `json:"nonce" doc:"The raw nonce the app generated; Apple's token carries its SHA-256."`
}

type AppleSignInMethodConnectInput struct {
	Authorization string `header:"Authorization"`
	Body          AppleSignInMethodConnectRequestBody
}

type AppleSignInMethodConnectOutput struct{}

type FinishSignInMethodConnectRequestBody struct {
	Code string `json:"code" doc:"The one-time code a finished connect returned with."`
}

type FinishSignInMethodConnectInput struct {
	Authorization string `header:"Authorization"`
	Body          FinishSignInMethodConnectRequestBody
}

type FinishSignInMethodConnectOutput struct{}

type DisconnectSignInMethodInput struct {
	Authorization string `header:"Authorization"`
	Provider      string `path:"provider" doc:"The provider to disconnect: google or apple."`
}

type DisconnectSignInMethodOutput struct{}

type EmailMethodRequestBody struct {
	Email string `json:"email"`
	Code  string `json:"code,omitempty"`
}
type EmailMethodInput struct {
	Authorization string `header:"Authorization"`
	Body          EmailMethodRequestBody
}
type EmailMethodOutput struct{}

func registerSignInMethodRoutes(api huma.API, h Handler) {
	huma.Register(api, huma.Operation{Method: http.MethodPost, Path: "/v1/me/sign-in-methods/email/start", DefaultStatus: http.StatusNoContent}, h.startEmailConnect)
	huma.Register(api, huma.Operation{Method: http.MethodPost, Path: "/v1/me/sign-in-methods/email/verify", DefaultStatus: http.StatusNoContent}, h.verifyEmailConnect)
	huma.Get(api, "/v1/me/sign-in-methods", h.listSignInMethods, sharedapi.WithOpenAPIExample(sharedapi.OpenAPIExample{
		Response: map[string]any{"methods": []map[string]any{
			{"provider": "google", "connected": true, "email": "alex@example.com", "is_private_email": false},
			{"provider": "apple", "connected": false, "email": nil, "is_private_email": false},
			{"provider": "email", "connected": false, "email": nil, "is_private_email": false},
		}},
	}))
	huma.Post(api, "/v1/me/sign-in-methods/{provider}/connect", h.startSignInMethodConnect, sharedapi.WithOpenAPIExample(sharedapi.OpenAPIExample{
		Response: map[string]any{"start_url": "https://accounts.google.com/o/oauth2/auth?client_id=example"},
	}))
	huma.Register(api, huma.Operation{Method: http.MethodPost, Path: "/v1/me/sign-in-methods/apple/mobile", DefaultStatus: http.StatusNoContent}, h.connectAppleSignInMethod)
	huma.Register(api, huma.Operation{Method: http.MethodPost, Path: "/v1/me/sign-in-methods/connect/finish", DefaultStatus: http.StatusNoContent}, h.finishSignInMethodConnect)
	operation := huma.Operation{Method: http.MethodDelete, Path: "/v1/me/sign-in-methods/{provider}", DefaultStatus: http.StatusNoContent}
	sharedapi.WithOpenAPIExample(sharedapi.OpenAPIExample{})(&operation)
	huma.Register(api, operation, h.disconnectSignInMethod)
}

func (h Handler) listSignInMethods(ctx context.Context, input *ListSignInMethodsInput) (*ListSignInMethodsOutput, error) {
	authenticated, authErr := h.signInMethodSession(ctx, input.Authorization)
	if authErr != nil {
		return nil, authErr
	}

	result, err := h.signInMethods.ListSignInMethods(ctx, signinmethodservice.ListSignInMethodsInput{UserID: authenticated.User.ID})
	if err != nil {
		return nil, signInMethodError(ctx, err)
	}

	return &ListSignInMethodsOutput{Body: ListSignInMethodsResponseBody{
		Methods: signInMethodBodies(h.offeredProviders(), result.Methods),
	}}, nil
}

func (h Handler) startSignInMethodConnect(ctx context.Context, input *StartSignInMethodConnectInput) (*StartSignInMethodConnectOutput, error) {
	authenticated, authErr := h.signInMethodSession(ctx, input.Authorization)
	if authErr != nil {
		return nil, authErr
	}

	provider, providerErr := h.connectableProvider(input.Provider)
	if providerErr != nil {
		return nil, providerErr
	}
	if provider == domainidentity.ProviderEmail {
		return nil, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, "use the email start route to connect Email")
	}

	appRedirect, appState, redirectErr := validateAppRedirect(input.Body.RedirectURI, input.Body.State, h.config.AppEnv != "production")
	if redirectErr != nil {
		return nil, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, redirectErr.Error())
	}

	result, err := h.signInMethods.StartConnect(ctx, signinmethodservice.StartConnectInput{
		AppRedirect: appRedirect,
		AppState:    appState,
		Provider:    provider,
		UserID:      authenticated.User.ID,
	})
	if err != nil {
		return nil, signInMethodError(ctx, err)
	}

	start := connectStart{intent: newConnectRequest(result.Intent)}
	var startURL string
	if provider == domainidentity.ProviderApple {
		startURL = h.appleSignIn.BeginConnect(start)
	} else {
		startURL = h.googleSignIn.BeginConnect(start)
	}

	return &StartSignInMethodConnectOutput{Body: StartSignInMethodConnectResponseBody{StartURL: startURL}}, nil
}

func (h Handler) connectAppleSignInMethod(ctx context.Context, input *AppleSignInMethodConnectInput) (*AppleSignInMethodConnectOutput, error) {
	authenticated, authErr := h.signInMethodSession(ctx, input.Authorization)
	if authErr != nil {
		return nil, authErr
	}

	if _, providerErr := h.connectableProvider(string(domainidentity.ProviderApple)); providerErr != nil {
		return nil, providerErr
	}

	identity, err := h.appleSignIn.CompleteMobileConnect(ctx, appleMobileSignInRequest{
		AuthorizationCode: input.Body.AuthorizationCode,
		IdentityToken:     input.Body.IdentityToken,
		Nonce:             input.Body.Nonce,
	})
	if err != nil {
		if isAppleCredentialFailure(err) {
			slog.Warn("apple sign-in method connect failed", "error", err.Error())
			return nil, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidCredentials, "apple did not accept that sign-in")
		}
		if errors.Is(err, applegateway.ErrUnconfigured) {
			return nil, sharedapi.Forbidden(sharedapi.ErrorKeyNotAvailable, "this server does not offer apple sign-in")
		}

		return nil, sharedapi.InternalError(ctx, err)
	}

	if _, err := h.signInMethods.Connect(ctx, signinmethodservice.ConnectInput{
		Identity: identity,
		UserID:   authenticated.User.ID,
	}); err != nil {
		return nil, signInMethodError(ctx, err)
	}

	return &AppleSignInMethodConnectOutput{}, nil
}

func (h Handler) finishSignInMethodConnect(ctx context.Context, input *FinishSignInMethodConnectInput) (*FinishSignInMethodConnectOutput, error) {
	authenticated, authErr := h.signInMethodSession(ctx, input.Authorization)
	if authErr != nil {
		return nil, authErr
	}

	if _, err := h.signInMethods.FinishConnect(ctx, signinmethodservice.FinishConnectInput{
		Code:   input.Body.Code,
		UserID: authenticated.User.ID,
	}); err != nil {
		return nil, signInMethodError(ctx, err)
	}

	return &FinishSignInMethodConnectOutput{}, nil
}

func (h Handler) disconnectSignInMethod(ctx context.Context, input *DisconnectSignInMethodInput) (*DisconnectSignInMethodOutput, error) {
	authenticated, authErr := h.signInMethodSession(ctx, input.Authorization)
	if authErr != nil {
		return nil, authErr
	}

	provider, providerErr := h.connectableProvider(input.Provider)
	if providerErr != nil {
		return nil, providerErr
	}

	if _, err := h.signInMethods.Disconnect(ctx, signinmethodservice.DisconnectInput{
		Provider: provider,
		UserID:   authenticated.User.ID,
	}); err != nil {
		return nil, signInMethodError(ctx, err)
	}

	return &DisconnectSignInMethodOutput{}, nil
}

// signInMethodSession refuses an agent token: only a browser session may change
// how the account is signed in to.
func (h Handler) signInMethodSession(ctx context.Context, authorization string) (sharedapi.Principal, error) {
	authenticated, err := sharedapi.AuthenticateMixed(ctx, h.authService, authorization)
	if err != nil {
		return sharedapi.Principal{}, err
	}
	if !authenticated.SessionOnly() {
		return sharedapi.Principal{}, sharedapi.Forbidden(sharedapi.ErrorKeySessionRequired, "managing sign-in methods needs a browser session")
	}

	return authenticated, nil
}

func (h Handler) offeredProviders() []string {
	return serverapi.AuthProviders(h.config, h.appleSignIn)
}

func (h Handler) connectableProvider(raw string) (domainidentity.Provider, error) {
	provider := domainidentity.Provider(strings.TrimSpace(strings.ToLower(raw)))
	switch provider {
	case domainidentity.ProviderGoogle, domainidentity.ProviderApple, domainidentity.ProviderEmail:
	default:
		return "", sharedapi.NotFound(sharedapi.ErrorKeyNotFound, "unknown sign-in method")
	}

	for _, name := range h.offeredProviders() {
		if name == string(provider) {
			return provider, nil
		}
	}

	return "", sharedapi.Forbidden(sharedapi.ErrorKeyNotAvailable, "this server does not offer that sign-in method")
}

func (h Handler) startEmailConnect(ctx context.Context, input *EmailMethodInput) (*EmailMethodOutput, error) {
	authenticated, err := h.signInMethodSession(ctx, input.Authorization)
	if err != nil {
		return nil, err
	}
	if _, err := h.connectableProvider(string(domainidentity.ProviderEmail)); err != nil {
		return nil, err
	}
	if err := h.signInMethods.StartEmailConnect(ctx, signinmethodservice.EmailConnectInput{UserID: authenticated.User.ID, Email: input.Body.Email}); err != nil {
		return nil, signInMethodEmailError(ctx, err)
	}
	return &EmailMethodOutput{}, nil
}

func (h Handler) verifyEmailConnect(ctx context.Context, input *EmailMethodInput) (*EmailMethodOutput, error) {
	authenticated, err := h.signInMethodSession(ctx, input.Authorization)
	if err != nil {
		return nil, err
	}
	if _, err := h.connectableProvider(string(domainidentity.ProviderEmail)); err != nil {
		return nil, err
	}
	if _, err := h.signInMethods.VerifyEmailConnect(ctx, signinmethodservice.EmailConnectInput{UserID: authenticated.User.ID, Email: input.Body.Email, Code: input.Body.Code}); err != nil {
		return nil, signInMethodEmailError(ctx, err)
	}
	return &EmailMethodOutput{}, nil
}

func signInMethodEmailError(ctx context.Context, err error) error {
	switch {
	case errors.Is(err, domainidentity.ErrAlreadyConnected):
		return sharedapi.Conflict(sharedapi.ErrorKeyAlreadyConnected, "email is already connected")
	case errors.Is(err, signinmethodservice.ErrEmailConnectInvalidCode):
		return sharedapi.Unauthorized(sharedapi.ErrorKeyInvalidCode, "sign-in code is invalid")
	case errors.Is(err, signinmethodservice.ErrEmailConnectExpired):
		return sharedapi.Gone(sharedapi.ErrorKeyCodeExpired, "sign-in code expired")
	case errors.Is(err, signinmethodservice.ErrEmailConnectRateLimited):
		return sharedapi.TooManyRequests(sharedapi.ErrorKeyTooManyAttempts, "too many sign-in attempts")
	case errors.Is(err, signinmethodservice.ErrEmailConnectUnavailable):
		return sharedapi.ServiceUnavailable(sharedapi.ErrorKeyEmailUnavailable, "email is unavailable")
	default:
		return signInMethodError(ctx, err)
	}
}

func signInMethodError(ctx context.Context, err error) error {
	switch {
	case errors.Is(err, domainidentity.ErrSignInMethodsNotAvailable):
		return sharedapi.Forbidden(sharedapi.ErrorKeyNotAvailable, "sign-in methods are not available for this person")
	case errors.Is(err, domainidentity.ErrIdentityInUse):
		return sharedapi.Conflict(sharedapi.ErrorKeyIdentityInUse, "that sign-in method belongs to another person")
	case errors.Is(err, domainidentity.ErrAlreadyConnected):
		return sharedapi.Conflict(sharedapi.ErrorKeyAlreadyConnected, "that sign-in method is already connected")
	case errors.Is(err, domainidentity.ErrLastSignInMethod):
		return sharedapi.Conflict(sharedapi.ErrorKeyLastSignInMethod, "this is the person's last sign-in method")
	case errors.Is(err, domainidentity.ErrSignInMethodNotConnected):
		return sharedapi.NotFound(sharedapi.ErrorKeyNotFound, "that sign-in method is not connected")
	case errors.Is(err, domainidentity.ErrConnectIntentNotFound):
		return sharedapi.Gone(sharedapi.ErrorKeyConnectExpired, "that connect flow expired or was already used")
	case errors.Is(err, domainidentity.ErrConnectGrantNotFound):
		return sharedapi.Gone(sharedapi.ErrorKeyConnectExpired, "that connect expired or was already used")
	case errors.Is(err, domainidentity.ErrConnectNotYours):
		return sharedapi.Forbidden(sharedapi.ErrorKeyConnectMismatch, "that connect belongs to another person")
	case errors.Is(err, domainidentity.ErrPersonDeleted):
		return sharedapi.Unauthorized(sharedapi.ErrorKeyInvalidSession, "invalid session")
	default:
		return sharedapi.InternalError(ctx, err)
	}
}

func signInMethodBodies(offered []string, methods []domainidentity.SignInMethod) []SignInMethodBody {
	bodies := make([]SignInMethodBody, 0, len(offered))
	for _, name := range offered {
		if name != string(domainidentity.ProviderGoogle) && name != string(domainidentity.ProviderApple) && name != string(domainidentity.ProviderEmail) {
			continue
		}

		body := SignInMethodBody{Provider: name}
		for _, method := range methods {
			if string(method.Provider) != name {
				continue
			}

			body.Connected = true
			body.IsPrivateEmail = method.IsPrivateEmail
			if method.Email != "" {
				email := method.Email
				body.Email = &email
			}
		}
		bodies = append(bodies, body)
	}

	return bodies
}

type appRedirectError struct{}

func (appRedirectError) Error() string {
	return "redirect_uri must use the chipin: scheme"
}

// validateAppRedirect accepts only a scheme the app registers. Expo Go's exp:
// redirects are accepted outside production, where the app has no chipin: scheme.
func validateAppRedirect(rawRedirect string, rawState string, allowDevelopmentRedirects bool) (string, string, error) {
	redirect := strings.TrimSpace(rawRedirect)
	if redirect == "" {
		return "", "", nil
	}

	state := strings.TrimSpace(rawState)
	if len(state) > appStateMaxLength {
		return "", "", appRedirectError{}
	}

	parsed, err := url.Parse(redirect)
	if err != nil || parsed.Scheme == "" {
		return "", "", appRedirectError{}
	}

	switch parsed.Scheme {
	case "chipin":
	case "exp", "exps":
		if !allowDevelopmentRedirects {
			return "", "", appRedirectError{}
		}
	default:
		return "", "", appRedirectError{}
	}

	return redirect, state, nil
}
