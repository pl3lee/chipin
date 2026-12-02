package auth

import (
	"context"
	"crypto/rand"
	"encoding/base64"
	"errors"
	"log/slog"
	"net/url"
	"regexp"
	"strings"
	"time"

	"github.com/pl3lee/chipin/api/internal/config"
	domainidentity "github.com/pl3lee/chipin/api/internal/domain/identity"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	authservice "github.com/pl3lee/chipin/api/internal/service/auth"
)

const googleOAuthStateTTL = 10 * time.Minute

// inviteTokenPattern is a group invite token (32 random bytes in base64url) with
// room to spare, so an unrelated query parameter is dropped at the door.
var inviteTokenPattern = regexp.MustCompile(`^[A-Za-z0-9_-]{1,86}$`)

const (
	googleAuthFailedErrorCode = "google_auth_failed"
	signupClosedErrorCode     = "signup_closed"
)

type googleSignInCallback struct {
	State      string
	Code       string
	OAuthError string
}

type googleSignInStart struct {
	WebState string
	Invite   string
}

type googleSignInProtocol interface {
	Begin(start googleSignInStart) string
	BeginConnect(start connectStart) string
	Complete(ctx context.Context, callback googleSignInCallback) string
}

type googleLogin interface {
	LoginWithGoogle(ctx context.Context, input authservice.LoginWithGoogleInput) (authservice.LoginWithGoogleOutput, error)
}

type googleStateStore interface {
	Store(state string, value oauthState)
	Consume(state string) (oauthState, bool)
}

type googleSignIn struct {
	connect         connectSession
	failureRedirect string
	generateState   func() (string, error)
	login           googleLogin
	provider        googleIdentityProvider
	stateStore      googleStateStore
	successRedirect string
}

func newGoogleSignIn(cfg config.Config, login googleLogin, connect connectSession) *googleSignIn {
	return &googleSignIn{
		connect:         connect,
		failureRedirect: cfg.GoogleAuthFailureRedirect,
		generateState:   func() (string, error) { return randomToken(24) },
		login:           login,
		provider:        newGoogleOAuthProvider(cfg),
		stateStore:      newOAuthStateStore(googleOAuthStateTTL),
		successRedirect: cfg.GoogleAuthSuccessRedirect,
	}
}

func (s *googleSignIn) Begin(start googleSignInStart) string {
	if !s.provider.Configured() {
		slog.Warn("google sign-in start missing oauth config")
		return s.failureURL(googleAuthFailedErrorCode)
	}

	state, err := s.generateState()
	if err != nil || state == "" {
		slog.Warn("google sign-in start failed to generate state", "error", err)
		return s.failureURL(googleAuthFailedErrorCode)
	}

	s.stateStore.Store(state, oauthState{
		invite:   inviteTokenFromRequest(start.Invite),
		webState: start.WebState,
	})
	return s.provider.AuthorizationURL(state)
}

// BeginConnect starts the provider round trip that adds Google to the person who
// asked for it. The intent is in the state; the provider only proves the subject.
func (s *googleSignIn) BeginConnect(start connectStart) string {
	if !s.provider.Configured() {
		slog.Warn("google connect start missing oauth config")
		return connectResultURL(start.intent, connectResultFailed)
	}

	state, err := s.generateState()
	if err != nil || state == "" {
		slog.Warn("google connect start failed to generate state", "error", err)
		return connectResultURL(start.intent, connectResultFailed)
	}

	s.stateStore.Store(state, oauthState{connect: &start.intent})
	return s.provider.AuthorizationURL(state)
}

func (s *googleSignIn) Complete(ctx context.Context, callback googleSignInCallback) string {
	storedState, ok := s.stateStore.Consume(callback.State)
	if !ok {
		slog.Warn(
			"google sign-in callback rejected state",
			"has_state", callback.State != "",
			"has_code", callback.Code != "",
			"oauth_error", callback.OAuthError,
		)
		return s.failureURL(googleAuthFailedErrorCode)
	}

	// A connect never signs anyone in: it only adds the identity the provider
	// proves to the person the intent names.
	if storedState.connect != nil {
		return s.completeConnect(ctx, *storedState.connect, callback)
	}

	if callback.OAuthError != "" {
		slog.Warn("google sign-in provider denied callback", "oauth_error", callback.OAuthError)
		return s.failureURL(googleAuthFailedErrorCode)
	}
	if !s.provider.Configured() || strings.TrimSpace(callback.Code) == "" {
		slog.Warn("google sign-in callback missing provider configuration or code")
		return s.failureURL(googleAuthFailedErrorCode)
	}

	identity, err := s.provider.ExchangeIdentity(ctx, callback.Code)
	if err != nil {
		slog.Warn("google sign-in identity exchange failed", "error", err)
		return s.failureURL(googleAuthFailedErrorCode)
	}
	if strings.TrimSpace(identity.Subject) == "" {
		slog.Warn("google sign-in callback returned incomplete identity")
		return s.failureURL(googleAuthFailedErrorCode)
	}

	loginResult, err := s.login.LoginWithGoogle(ctx, authservice.LoginWithGoogleInput{
		GoogleSubject:      identity.Subject,
		Email:              identity.Email,
		EmailVerified:      identity.EmailVerified,
		EmailAuthoritative: identity.EmailAuthoritative,
		Name:               identity.Name,
		AvatarURL:          identity.AvatarURL,
		InviteToken:        storedState.invite,
	})
	if err != nil {
		if errors.Is(err, domainuser.ErrSignupClosed) {
			slog.Info("google sign-in refused a new account on an invite-only server")
			return s.failureURL(signupClosedErrorCode)
		}
		slog.Warn("google sign-in application login failed", "error", err)
		return s.failureURL(googleAuthFailedErrorCode)
	}
	if strings.TrimSpace(loginResult.SessionToken) == "" {
		slog.Warn("google sign-in application login returned empty session token")
		return s.failureURL(googleAuthFailedErrorCode)
	}

	target := s.successRedirect
	if storedState.webState != "" {
		target = appendRedirectQuery(target, "state", storedState.webState)
	}
	return appendRedirectQuery(target, "sessionToken", loginResult.SessionToken)
}

func (s *googleSignIn) completeConnect(ctx context.Context, connect connectRequest, callback googleSignInCallback) string {
	if callback.OAuthError != "" {
		slog.Warn("google connect provider denied callback", "oauth_error", callback.OAuthError)
		return connectResultURL(connect, connectResultFailed)
	}

	intent, failed := consumeConnect(ctx, s.connect, connect, domainidentity.ProviderGoogle)
	if failed != "" {
		return failed
	}

	if !s.provider.Configured() || strings.TrimSpace(callback.Code) == "" {
		slog.Warn("google connect callback missing provider configuration or code")
		return connectResultURL(connect, connectResultFailed)
	}

	identity, err := s.provider.ExchangeIdentity(ctx, callback.Code)
	if err != nil {
		slog.Warn("google connect identity exchange failed", "error", err)
		return connectResultURL(connect, connectResultFailed)
	}
	if strings.TrimSpace(identity.Subject) == "" {
		slog.Warn("google connect callback returned incomplete identity")
		return connectResultURL(connect, connectResultFailed)
	}

	return finishConnect(ctx, s.connect, intent, connect, googleConnectIdentity(identity))
}

func (s *googleSignIn) failureURL(errorCode string) string {
	return appendRedirectQuery(s.failureRedirect, "error", errorCode)
}

func inviteTokenFromRequest(value string) string {
	candidate := strings.TrimSpace(value)
	if !inviteTokenPattern.MatchString(candidate) {
		return ""
	}

	return candidate
}

func randomToken(size int) (string, error) {
	if size <= 0 {
		return "", errors.New("random token size must be positive")
	}
	buf := make([]byte, size)
	if _, err := rand.Read(buf); err != nil {
		return "", err
	}
	return base64.RawURLEncoding.EncodeToString(buf), nil
}

func appendRedirectQuery(target, key, value string) string {
	if target == "" {
		target = "/"
	}

	parsedURL, err := url.Parse(target)
	if err != nil {
		if !strings.Contains(target, "?") {
			return target + "?" + key + "=" + url.QueryEscape(value)
		}
		if !strings.Contains(target, key+"=") {
			return target + "&" + key + "=" + url.QueryEscape(value)
		}
		return target
	}

	query := parsedURL.Query()
	query.Set(key, value)
	parsedURL.RawQuery = query.Encode()
	return parsedURL.String()
}
