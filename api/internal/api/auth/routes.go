package auth

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"

	"github.com/danielgtaylor/huma/v2"
	"github.com/go-chi/chi/v5"
	sharedapi "github.com/pl3lee/chipin/api/internal/api/shared"
	"github.com/pl3lee/chipin/api/internal/config"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	authservice "github.com/pl3lee/chipin/api/internal/service/auth"
)

type Handler struct {
	authService  sharedapi.AuthService
	config       config.Config
	googleSignIn googleSignInProtocol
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

func RegisterRoutes(api huma.API, authService sharedapi.AuthService) {
	RegisterRoutesWithConfig(api, config.Config{}, authService)
}

func RegisterRoutesWithConfig(api huma.API, cfg config.Config, authService sharedapi.AuthService) {
	h := newHandler(cfg, authService)
	registerRoutes(api, h)
}

func registerRoutes(api huma.API, h Handler) {
	huma.Register(api, huma.Operation{Method: http.MethodGet, Path: "/v1/auth/google/start", DefaultStatus: http.StatusFound}, h.googleStart)
	huma.Register(api, huma.Operation{Method: http.MethodGet, Path: "/v1/auth/google/callback", DefaultStatus: http.StatusFound}, h.googleCallback)
	huma.Post(api, "/v1/auth/logout", h.logout, sharedapi.WithOpenAPIExample(sharedapi.OpenAPIExample{
		Response: map[string]any{"status": "ok"},
	}))
	huma.Register(api, huma.Operation{Method: http.MethodPost, Path: "/test/auth/session", Hidden: true}, h.testSession)
}

func newHandler(cfg config.Config, authService sharedapi.AuthService) Handler {
	return Handler{
		authService:  authService,
		config:       cfg,
		googleSignIn: newGoogleSignIn(cfg, authService),
	}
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

func (h Handler) testSession(ctx context.Context, input *TestSessionInput) (*TestSessionOutput, error) {
	if h.config.AppEnv != "test" {
		return nil, sharedapi.NotFound(sharedapi.ErrorKeyNotFound, "not found")
	}
	if h.config.E2EAuthSecret == "" || input.XTestAuthSecret != h.config.E2EAuthSecret {
		return nil, sharedapi.Unauthorized(sharedapi.ErrorKeyInvalidCredentials, "unauthorized")
	}

	result, createErr := h.authService.CreateTestSession(ctx, authservice.CreateTestSessionInput{
		Email: input.Body.Email,
		Name:  input.Body.Name,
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

func (h Handler) redirect(target string) *RedirectOutput {
	return &RedirectOutput{Location: target}
}

type SignupResponseBody struct {
	Mode domainuser.SignupMode `json:"mode"`
}

// RegisterSignupRoute answers the web app's mobile discovery document, which
// needs the sign-up rule before anyone is signed in.
func RegisterSignupRoute(router chi.Router, cfg config.Config) {
	router.Get("/v1/auth/signup", func(w http.ResponseWriter, _ *http.Request) {
		body, err := json.Marshal(SignupResponseBody{Mode: cfg.SignupMode.Resolved()})
		if err != nil {
			http.Error(w, "Internal Server Error", http.StatusInternalServerError)
			return
		}

		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write(body)
	})
}
