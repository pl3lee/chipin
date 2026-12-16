package auth

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"net/url"

	"github.com/danielgtaylor/huma/v2"
	sharedapi "github.com/pl3lee/chipin/api/internal/api/shared"
	"github.com/pl3lee/chipin/api/internal/config"
	domainidentity "github.com/pl3lee/chipin/api/internal/domain/identity"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	applegateway "github.com/pl3lee/chipin/api/internal/gateway/apple"
	authservice "github.com/pl3lee/chipin/api/internal/service/auth"
	signinmethodservice "github.com/pl3lee/chipin/api/internal/service/signinmethod"
)

type Handler struct {
	appleSignIn   appleSignInProtocol
	authService   sharedapi.AuthService
	config        config.Config
	googleSignIn  googleSignInProtocol
	reviewSignIn  sharedapi.ReviewSignInService
	signInMethods SignInMethodService
}

type SignInMethodService interface {
	ListSignInMethods(ctx context.Context, input signinmethodservice.ListSignInMethodsInput) (signinmethodservice.ListSignInMethodsOutput, error)
	StartConnect(ctx context.Context, input signinmethodservice.StartConnectInput) (signinmethodservice.StartConnectOutput, error)
	ConsumeConnect(ctx context.Context, input signinmethodservice.ConsumeConnectInput) (signinmethodservice.ConsumeConnectOutput, error)
	HoldConnect(ctx context.Context, input signinmethodservice.HoldConnectInput) (signinmethodservice.HoldConnectOutput, error)
	FinishConnect(ctx context.Context, input signinmethodservice.FinishConnectInput) (signinmethodservice.FinishConnectOutput, error)
	Connect(ctx context.Context, input signinmethodservice.ConnectInput) (signinmethodservice.ConnectOutput, error)
	Disconnect(ctx context.Context, input signinmethodservice.DisconnectInput) (signinmethodservice.DisconnectOutput, error)
	StartEmailConnect(ctx context.Context, input signinmethodservice.EmailConnectInput) error
	VerifyEmailConnect(ctx context.Context, input signinmethodservice.EmailConnectInput) (signinmethodservice.ConnectOutput, error)
}

type LogoutResponseBody struct {
	Status string `json:"status"`
}

type LogoutInput struct {
	Authorization string `header:"Authorization"`
}

type LogoutOutput struct {
	Body LogoutResponseBody
}

type GoogleStartInput struct {
	WebState string `query:"web_state"`
	Invite   string `query:"invite"`
}

type AppleStartInput struct {
	WebState string `query:"web_state"`
	Invite   string `query:"invite"`
}

type EmailStartRequestBody struct {
	Email string `json:"email"`
}
type EmailStartInput struct{ Body EmailStartRequestBody }
type EmailVerifyRequestBody struct {
	Email  string `json:"email"`
	Code   string `json:"code"`
	Invite string `json:"invite,omitempty"`
}
type EmailVerifyInput struct{ Body EmailVerifyRequestBody }
type EmailVerifyResponseBody struct {
	SessionToken string `json:"session_token"`
}
type EmailVerifyOutput struct{ Body EmailVerifyResponseBody }

// AppleCallbackInput is Apple's form_post callback. Apple posts it as
// application/x-www-form-urlencoded, which is not JSON, so the handler reads the
// body itself.
type AppleCallbackInput struct {
	RawBody []byte `contentType:"application/x-www-form-urlencoded" doc:"Apple's form_post authorization response."`
}

type AppleMobileSignInRequestBody struct {
	IdentityToken     string `json:"identity_token" doc:"The identity token of the Apple credential."`
	AuthorizationCode string `json:"authorization_code" doc:"The authorization code of the same credential."`
	Nonce             string `json:"nonce" doc:"The raw nonce the app generated; Apple's token carries its SHA-256."`
	Name              string `json:"name,omitempty" doc:"The person's name, which Apple shares on the first authorization only."`
	Invite            string `json:"invite,omitempty" doc:"The group invite the person followed, if any."`
}

type AppleMobileSignInInput struct {
	Body AppleMobileSignInRequestBody
}

type AppleMobileSignInResponseBody struct {
	SessionToken string `json:"session_token"`
}

type AppleMobileSignInOutput struct {
	Body AppleMobileSignInResponseBody
}

type GoogleCallbackInput struct {
	State      string `query:"state"`
	Code       string `query:"code"`
	OAuthError string `query:"error"`
}

type RedirectOutput struct {
	Location string `header:"Location"`
}

type TestSessionRequestBody struct {
	Email string `json:"email"`
	Name  string `json:"name"`
	// NeedsOnboarding asks for a person who has not finished the flow.
	NeedsOnboarding bool `json:"needs_onboarding,omitempty"`
}

type TestSessionResponseBody struct {
	UserID       string `json:"user_id"`
	Email        string `json:"email"`
	Name         string `json:"name"`
	SessionToken string `json:"session_token"`
}

type TestSessionInput struct {
	XTestAuthSecret string `header:"X-Test-Auth-Secret"`
	Body            TestSessionRequestBody
}

type TestSessionOutput struct {
	Body TestSessionResponseBody
}

type SignupResponseBody struct {
	Mode domainuser.SignupMode `json:"mode" enum:"open,invited" doc:"Who may create an account on this server."`
}

type SignupOutput struct {
	Body SignupResponseBody
}

func RegisterRoutes(api huma.API, authService sharedapi.AuthService, signInMethods SignInMethodService) {
	RegisterRoutesWithConfig(api, config.Config{}, nil, authService, nil, signInMethods)
}

func RegisterRoutesWithConfig(api huma.API, cfg config.Config, apple AppleIdentityProvider, authService sharedapi.AuthService, reviewSignIn sharedapi.ReviewSignInService, signInMethods SignInMethodService) {
	h := newHandler(cfg, apple, authService, reviewSignIn, signInMethods)
	registerRoutes(api, h)
}

func registerRoutes(api huma.API, h Handler) {
	huma.Register(api, huma.Operation{Method: http.MethodPost, Path: "/v1/auth/email/start", DefaultStatus: http.StatusNoContent}, h.emailStart)
	huma.Register(api, huma.Operation{Method: http.MethodPost, Path: "/v1/auth/email/verify", DefaultStatus: http.StatusOK}, h.emailVerify)
	huma.Register(api, huma.Operation{Method: http.MethodGet, Path: "/v1/auth/google/start", DefaultStatus: http.StatusFound}, h.googleStart)
	huma.Register(api, huma.Operation{Method: http.MethodGet, Path: "/v1/auth/google/callback", DefaultStatus: http.StatusFound}, h.googleCallback)
	huma.Register(api, huma.Operation{Method: http.MethodGet, Path: "/v1/auth/apple/start", DefaultStatus: http.StatusFound}, h.appleStart)
	// Apple posts the authorization response here as a form, which no client
	// needs to repeat, so the operation stays out of the generated clients.
	huma.Register(api, huma.Operation{Method: http.MethodPost, Path: "/v1/auth/apple/callback", DefaultStatus: http.StatusSeeOther, Hidden: true}, h.appleCallback)
	huma.Register(api, huma.Operation{Method: http.MethodPost, Path: "/v1/auth/apple/mobile", DefaultStatus: http.StatusOK}, h.appleMobileSignIn)
	// Registered always: the handler answers 404 without the review account.
	huma.Post(api, "/v1/auth/review/session", h.reviewSession, sharedapi.WithOpenAPIExample(sharedapi.OpenAPIExample{
		Response: map[string]any{"session_token": "chs_session_example"},
	}))
	huma.Post(api, "/v1/auth/logout", h.logout, sharedapi.WithOpenAPIExample(sharedapi.OpenAPIExample{
		Response: map[string]any{"status": "ok"},
	}))
	registerSignInMethodRoutes(api, h)
	huma.Register(api, huma.Operation{Method: http.MethodPost, Path: "/test/auth/session", Hidden: true}, h.testSession)
	huma.Register(api, huma.Operation{Method: http.MethodPost, Path: "/test/auth/identity", DefaultStatus: http.StatusNoContent, Hidden: true}, h.testSignInIdentity)
	huma.Register(api, huma.Operation{Method: http.MethodPost, Path: "/test/auth/connect-grant", Hidden: true}, h.testConnectGrant)
	huma.Get(api, "/v1/auth/signup", h.signup, sharedapi.WithOpenAPIExample(sharedapi.OpenAPIExample{
		Response: map[string]any{"mode": "open"},
	}))
}

func newHandler(cfg config.Config, apple AppleIdentityProvider, authService sharedapi.AuthService, reviewSignIn sharedapi.ReviewSignInService, signInMethods SignInMethodService) Handler {
	return Handler{
		appleSignIn:   newAppleSignIn(apple, cfg, authService, signInMethods),
		authService:   authService,
		config:        cfg,
		googleSignIn:  newGoogleSignIn(cfg, authService, signInMethods),
		reviewSignIn:  reviewSignIn,
		signInMethods: signInMethods,
	}
}

func (h Handler) emailStart(ctx context.Context, input *EmailStartInput) (*struct{}, error) {
	if !h.config.EmailConfigured() {
		return nil, sharedapi.NotFound(sharedapi.ErrorKeyNotFound, "not found")
	}
	err := h.authService.StartEmailSignIn(ctx, input.Body.Email)
	switch {
	case err == nil:
		return nil, nil
	case errors.Is(err, domainuser.ErrInvalidEmail):
		return nil, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidEmail, "email is invalid")
	case errors.Is(err, authservice.ErrEmailTooManyAttempts):
		return nil, sharedapi.TooManyRequests(sharedapi.ErrorKeyTooManyAttempts, "too many sign-in attempts")
	case errors.Is(err, authservice.ErrEmailUnavailable):
		slog.ErrorContext(ctx, "email sign-in message could not be sent", "error", err)
		return nil, sharedapi.ServiceUnavailable(sharedapi.ErrorKeyEmailUnavailable, "email is unavailable")
	default:
		return nil, sharedapi.InternalError(ctx, err)
	}
}

func (h Handler) emailVerify(ctx context.Context, input *EmailVerifyInput) (*EmailVerifyOutput, error) {
	if !h.config.EmailConfigured() {
		return nil, sharedapi.NotFound(sharedapi.ErrorKeyNotFound, "not found")
	}
	result, err := h.authService.LoginWithEmail(ctx, authservice.LoginWithEmailInput{Email: input.Body.Email, Code: input.Body.Code, InviteToken: input.Body.Invite})
	switch {
	case err == nil:
	case errors.Is(err, domainuser.ErrInvalidEmail):
		return nil, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidEmail, "email is invalid")
	case errors.Is(err, authservice.ErrEmailInvalidCode):
		return nil, sharedapi.Unauthorized(sharedapi.ErrorKeyInvalidCode, "sign-in code is invalid")
	case errors.Is(err, authservice.ErrEmailCodeExpired):
		return nil, sharedapi.Gone(sharedapi.ErrorKeyCodeExpired, "sign-in code expired")
	case errors.Is(err, domainuser.ErrSignupClosed):
		return nil, sharedapi.Forbidden(sharedapi.ErrorKeySignupClosed, "sign-up is closed")
	default:
		return nil, sharedapi.InternalError(ctx, err)
	}
	return &EmailVerifyOutput{Body: EmailVerifyResponseBody{SessionToken: result.SessionToken}}, nil
}

func (h Handler) logout(ctx context.Context, input *LogoutInput) (*LogoutOutput, error) {
	authenticated, authErr := sharedapi.AuthenticateSession(ctx, h.authService, input.Authorization)
	if authErr != nil {
		return nil, authErr
	}

	_, logoutErr := h.authService.Logout(ctx, authservice.LogoutInput{Session: authenticated.Session})
	if logoutErr != nil {
		return nil, sharedapi.InternalError(ctx, logoutErr)
	}

	out := &LogoutOutput{}
	out.Body.Status = "ok"
	return out, nil
}

func (h Handler) googleStart(_ context.Context, input *GoogleStartInput) (*RedirectOutput, error) {
	return h.redirect(h.googleSignIn.Begin(googleSignInStart{
		WebState: input.WebState,
		Invite:   input.Invite,
	})), nil
}

func (h Handler) googleCallback(ctx context.Context, input *GoogleCallbackInput) (*RedirectOutput, error) {
	return h.redirect(h.googleSignIn.Complete(ctx, googleSignInCallback{
		State:      input.State,
		Code:       input.Code,
		OAuthError: input.OAuthError,
	})), nil
}

func (h Handler) appleStart(_ context.Context, input *AppleStartInput) (*RedirectOutput, error) {
	return h.redirect(h.appleSignIn.Begin(appleSignInStart{
		WebState: input.WebState,
		Invite:   input.Invite,
	})), nil
}

func (h Handler) appleCallback(ctx context.Context, input *AppleCallbackInput) (*RedirectOutput, error) {
	form, err := url.ParseQuery(string(input.RawBody))
	if err != nil {
		slog.Warn("apple sign-in callback body is not a form", "error", err.Error())
		return h.redirect(h.appleSignIn.Complete(ctx, appleSignInCallback{})), nil
	}

	return h.redirect(h.appleSignIn.Complete(ctx, appleSignInCallback{
		State:         form.Get("state"),
		Code:          form.Get("code"),
		IdentityToken: form.Get("id_token"),
		User:          form.Get("user"),
		Error:         form.Get("error"),
	})), nil
}

func (h Handler) appleMobileSignIn(ctx context.Context, input *AppleMobileSignInInput) (*AppleMobileSignInOutput, error) {
	result, err := h.appleSignIn.CompleteMobile(ctx, appleMobileSignInRequest{
		IdentityToken:     input.Body.IdentityToken,
		AuthorizationCode: input.Body.AuthorizationCode,
		Nonce:             input.Body.Nonce,
		Name:              input.Body.Name,
		Invite:            input.Body.Invite,
	})
	switch {
	case err == nil:
	case errors.Is(err, domainuser.ErrSignupClosed):
		return nil, sharedapi.Forbidden(sharedapi.ErrorKeySignupClosed, "this server is invite-only")
	case errors.Is(err, domainidentity.ErrInvalidSubject), errors.Is(err, domainuser.ErrInvalidEmail):
		return nil, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, "invalid apple sign-in")
	case isAppleCredentialFailure(err):
		slog.Warn("apple app sign-in failed", "error", err.Error())
		return nil, sharedapi.Unauthorized(sharedapi.ErrorKeyInvalidCredentials, "invalid apple sign-in")
	default:
		// A store failure is not a bad credential.
		return nil, sharedapi.InternalError(ctx, err)
	}

	return &AppleMobileSignInOutput{Body: AppleMobileSignInResponseBody(result)}, nil
}

// isAppleCredentialFailure lists the gateway errors that mean the presented
// Apple credential itself was bad. Everything else, including a failed code
// exchange or an unavailable database, is an internal failure.
func isAppleCredentialFailure(err error) bool {
	for _, target := range []error{
		applegateway.ErrMalformedToken,
		applegateway.ErrInvalidSignature,
		applegateway.ErrUnknownKeyID,
		applegateway.ErrInvalidIssuer,
		applegateway.ErrInvalidAudience,
		applegateway.ErrExpiredToken,
		applegateway.ErrInvalidGrant,
		applegateway.ErrInvalidNonce,
		applegateway.ErrIdentityMismatch,
		applegateway.ErrMissingNonce,
	} {
		if errors.Is(err, target) {
			return true
		}
	}

	return false
}

func (h Handler) testSession(ctx context.Context, input *TestSessionInput) (*TestSessionOutput, error) {
	if h.config.AppEnv != "test" {
		return nil, sharedapi.NotFound(sharedapi.ErrorKeyNotFound, "not found")
	}
	if h.config.E2EAuthSecret == "" || input.XTestAuthSecret != h.config.E2EAuthSecret {
		return nil, sharedapi.Unauthorized(sharedapi.ErrorKeyInvalidCredentials, "unauthorized")
	}

	result, createErr := h.authService.CreateTestSession(ctx, authservice.CreateTestSessionInput{
		Email:           input.Body.Email,
		Name:            input.Body.Name,
		NeedsOnboarding: input.Body.NeedsOnboarding,
	})
	if createErr != nil {
		if errors.Is(createErr, domainuser.ErrInvalidEmail) {
			return nil, sharedapi.BadRequest(sharedapi.ErrorKeyInvalidEmail, "invalid email")
		}
		if errors.Is(createErr, domainuser.ErrSignupClosed) {
			return nil, sharedapi.Forbidden(sharedapi.ErrorKeySignupClosed, "this server is invite-only")
		}
		return nil, sharedapi.InternalError(ctx, createErr)
	}

	return &TestSessionOutput{Body: TestSessionResponseBody{
		UserID:       result.User.ID.String(),
		Email:        result.User.Email,
		Name:         result.User.Name,
		SessionToken: result.SessionToken,
	}}, nil
}

// signup tells the web app, before anyone is signed in, whether this server
// makes accounts for everyone or only for invited people.
func (h Handler) signup(_ context.Context, _ *struct{}) (*SignupOutput, error) {
	return &SignupOutput{Body: SignupResponseBody{Mode: h.config.SignupMode.Resolved()}}, nil
}

func (h Handler) redirect(target string) *RedirectOutput {
	return &RedirectOutput{Location: target}
}
