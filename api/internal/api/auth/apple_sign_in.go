package auth

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"strings"
	"time"

	"github.com/pl3lee/chipin/api/internal/config"
	domainidentity "github.com/pl3lee/chipin/api/internal/domain/identity"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	applegateway "github.com/pl3lee/chipin/api/internal/gateway/apple"
	authservice "github.com/pl3lee/chipin/api/internal/service/auth"
)

const appleOAuthStateTTL = 10 * time.Minute

const (
	appleAuthFailedErrorCode = "apple_auth_failed"
	applePersonNameMaxLength = 80
)

// appleAuthorizationUser is the profile Apple posts with the first authorization
// of the web flow, and the shape the app sends after the first native one.
type appleAuthorizationUser struct {
	Name  applePersonName `json:"name"`
	Email string          `json:"email"`
}

type applePersonName struct {
	FirstName string `json:"firstName"`
	LastName  string `json:"lastName"`
}

func (n applePersonName) displayName() string {
	return strings.TrimSpace(strings.TrimSpace(n.FirstName) + " " + strings.TrimSpace(n.LastName))
}

// appleDisplayNameOf reads the name out of Apple's profile JSON. Apple sends it
// only on the first authorization, and sends nothing at all after that, so a
// missing or unreadable profile is not a failure.
func appleDisplayNameOf(profileJSON string) string {
	trimmed := strings.TrimSpace(profileJSON)
	if trimmed == "" {
		return ""
	}

	var profile appleAuthorizationUser
	if err := json.Unmarshal([]byte(trimmed), &profile); err != nil {
		slog.Warn("apple sign-in profile is not readable", "error", err.Error())
		return ""
	}

	displayName := profile.Name.displayName()
	runes := []rune(displayName)
	if len(runes) > applePersonNameMaxLength {
		return strings.TrimSpace(string(runes[:applePersonNameMaxLength]))
	}

	return displayName
}

type appleSignInStart struct {
	WebState string
	Invite   string
}

type appleSignInCallback struct {
	State         string
	Code          string
	IdentityToken string
	User          string
	Error         string
}

// appleMobileSignInRequest is what the iOS app sends after the native sheet
// returns: the identity token and code it received, the raw nonce it generated,
// and the name Apple shares on the first authorization only.
type appleMobileSignInRequest struct {
	IdentityToken     string
	AuthorizationCode string
	Nonce             string
	Name              string
	Invite            string
}

type appleSignInResult struct {
	SessionToken string
}

// appleIdentityProvider is Apple's identity service as this flow needs it.
type appleIdentityProvider interface {
	Configured() bool
	AuthorizationURL(input applegateway.AuthorizationInput) string
	CompleteNativeSignIn(ctx context.Context, input applegateway.NativeSignInInput) (applegateway.Identity, error)
	CompleteWebSignIn(ctx context.Context, input applegateway.WebSignInInput) (applegateway.Identity, error)
}

type appleSignInProtocol interface {
	Begin(start appleSignInStart) string
	BeginConnect(start connectStart) string
	Complete(ctx context.Context, callback appleSignInCallback) string
	CompleteMobile(ctx context.Context, request appleMobileSignInRequest) (appleSignInResult, error)
	CompleteMobileConnect(ctx context.Context, request appleMobileSignInRequest) (domainidentity.Identity, error)
}

type appleLogin interface {
	LoginWithApple(ctx context.Context, input authservice.LoginWithAppleInput) (authservice.LoginWithAppleOutput, error)
}

type appleSignIn struct {
	connect         connectSession
	failureRedirect string
	generateNonce   func() (string, error)
	generateState   func() (string, error)
	login           appleLogin
	provider        appleIdentityProvider
	stateStore      *oauthStateStore
	successRedirect string
}

func newAppleSignIn(cfg config.Config, login appleLogin, connect connectSession) *appleSignIn {
	provider := applegateway.NewClient(applegateway.Config{
		BaseURL:       cfg.AppleBaseURL,
		BundleID:      cfg.AppleBundleID,
		KeyID:         cfg.AppleKeyID,
		PrivateKeyPEM: cfg.ApplePrivateKey,
		RedirectURL:   cfg.AppleRedirectURL,
		ServicesID:    cfg.AppleServicesID,
		TeamID:        cfg.AppleTeamID,
	})
	if !provider.Configured() && provider.ConfigError() != nil {
		slog.Warn("apple sign-in disabled by an unusable private key", "error", provider.ConfigError().Error())
	}

	return &appleSignIn{
		connect:         connect,
		failureRedirect: cfg.GoogleAuthFailureRedirect,
		generateNonce:   func() (string, error) { return randomToken(24) },
		generateState:   func() (string, error) { return randomToken(24) },
		login:           login,
		provider:        provider,
		stateStore:      newOAuthStateStore(appleOAuthStateTTL),
		successRedirect: cfg.GoogleAuthSuccessRedirect,
	}
}

func (s *appleSignIn) Begin(start appleSignInStart) string {
	if !s.provider.Configured() {
		slog.Warn("apple sign-in start missing configuration")
		return s.failureURL(appleAuthFailedErrorCode)
	}

	state, err := s.generateState()
	if err != nil || state == "" {
		slog.Warn("apple sign-in start failed to generate state", "error", err)
		return s.failureURL(appleAuthFailedErrorCode)
	}

	nonce, err := s.generateNonce()
	if err != nil || nonce == "" {
		slog.Warn("apple sign-in start failed to generate nonce", "error", err)
		return s.failureURL(appleAuthFailedErrorCode)
	}

	s.stateStore.Store(state, oauthState{
		invite:   inviteTokenFromRequest(start.Invite),
		nonce:    nonce,
		webState: start.WebState,
	})

	return s.provider.AuthorizationURL(applegateway.AuthorizationInput{Nonce: nonce, State: state})
}

// BeginConnect starts the Apple round trip that adds Apple to the person who
// asked for it. The nonce stays bound to the state exactly as a sign-in binds it,
// so the identity token this flow returns is verified for this request alone.
func (s *appleSignIn) BeginConnect(start connectStart) string {
	if !s.provider.Configured() {
		slog.Warn("apple connect start missing configuration")
		return connectResultURL(start.intent, connectResultFailed)
	}

	state, err := s.generateState()
	if err != nil || state == "" {
		slog.Warn("apple connect start failed to generate state", "error", err)
		return connectResultURL(start.intent, connectResultFailed)
	}

	nonce, err := s.generateNonce()
	if err != nil || nonce == "" {
		slog.Warn("apple connect start failed to generate nonce", "error", err)
		return connectResultURL(start.intent, connectResultFailed)
	}

	s.stateStore.Store(state, oauthState{connect: &start.intent, nonce: nonce})

	return s.provider.AuthorizationURL(applegateway.AuthorizationInput{Nonce: nonce, State: state})
}

func (s *appleSignIn) Complete(ctx context.Context, callback appleSignInCallback) string {
	storedState, ok := s.stateStore.Consume(callback.State)
	if !ok {
		slog.Warn(
			"apple sign-in callback rejected state",
			"has_state", callback.State != "",
			"has_code", callback.Code != "",
			"oauth_error", callback.Error,
		)
		return s.failureURL(appleAuthFailedErrorCode)
	}

	if storedState.connect != nil {
		return s.completeConnect(ctx, *storedState.connect, storedState.nonce, callback)
	}

	if callback.Error != "" {
		slog.Warn("apple sign-in provider denied callback", "oauth_error", callback.Error)
		return s.failureURL(appleAuthFailedErrorCode)
	}
	if strings.TrimSpace(callback.Code) == "" {
		slog.Warn("apple sign-in callback is missing the authorization code")
		return s.failureURL(appleAuthFailedErrorCode)
	}

	identity, err := s.provider.CompleteWebSignIn(ctx, applegateway.WebSignInInput{
		Code:  callback.Code,
		Nonce: storedState.nonce,
	})
	if err != nil {
		slog.Warn("apple sign-in code exchange or identity token verification failed", "error", err.Error())
		return s.failureURL(appleAuthFailedErrorCode)
	}

	loginResult, err := s.login.LoginWithApple(ctx, authservice.LoginWithAppleInput{
		AppleSubject:   identity.Subject,
		Email:          identity.Email,
		EmailVerified:  identity.EmailVerified,
		IsPrivateEmail: identity.IsPrivateEmail,
		Name:           appleDisplayNameOf(callback.User),
		ClientID:       identity.ClientID,
		RefreshToken:   identity.RefreshToken,
		InviteToken:    storedState.invite,
	})
	if err != nil {
		if errors.Is(err, domainuser.ErrSignupClosed) {
			slog.Info("apple sign-in refused a new account on an invite-only server")
			return s.failureURL(signupClosedErrorCode)
		}
		slog.Warn("apple sign-in application login failed", "error", err.Error())
		return s.failureURL(appleAuthFailedErrorCode)
	}
	if strings.TrimSpace(loginResult.SessionToken) == "" {
		slog.Warn("apple sign-in application login returned empty session token")
		return s.failureURL(appleAuthFailedErrorCode)
	}

	return s.successURL(storedState.webState, loginResult.SessionToken)
}

func (s *appleSignIn) completeConnect(ctx context.Context, connect connectRequest, nonce string, callback appleSignInCallback) string {
	if callback.Error != "" {
		slog.Warn("apple connect provider denied callback", "oauth_error", callback.Error)
		return connectResultURL(connect, connectResultFailed)
	}

	intent, failed := consumeConnect(ctx, s.connect, connect, domainidentity.ProviderApple)
	if failed != "" {
		return failed
	}

	if strings.TrimSpace(callback.Code) == "" {
		slog.Warn("apple connect callback is missing the authorization code")
		return connectResultURL(connect, connectResultFailed)
	}

	identity, err := s.provider.CompleteWebSignIn(ctx, applegateway.WebSignInInput{
		Code:  callback.Code,
		Nonce: nonce,
	})
	if err != nil {
		slog.Warn("apple connect code exchange or identity token verification failed", "error", err.Error())
		return connectResultURL(connect, connectResultFailed)
	}

	return finishConnect(ctx, s.connect, intent, connect, appleConnectIdentity(identity))
}

func (s *appleSignIn) CompleteMobile(ctx context.Context, request appleMobileSignInRequest) (appleSignInResult, error) {
	identity, err := s.CompleteMobileIdentity(ctx, request)
	if err != nil {
		return appleSignInResult{}, err
	}

	loginResult, err := s.login.LoginWithApple(ctx, authservice.LoginWithAppleInput{
		AppleSubject:   identity.Subject,
		Email:          identity.Email,
		EmailVerified:  identity.EmailVerified,
		IsPrivateEmail: identity.IsPrivateEmail,
		Name:           strings.TrimSpace(request.Name),
		ClientID:       identity.ClientID,
		RefreshToken:   identity.RefreshToken,
		InviteToken:    inviteTokenFromRequest(request.Invite),
	})
	if err != nil {
		return appleSignInResult{}, fmt.Errorf("log in with apple: %w", err)
	}
	if strings.TrimSpace(loginResult.SessionToken) == "" {
		return appleSignInResult{}, errors.New("apple sign-in returned an empty session token")
	}

	return appleSignInResult{SessionToken: loginResult.SessionToken}, nil
}

// CompleteMobileConnect verifies the credential the app's own Apple sheet
// returned and hands back the identity it proves, for the signed-in person to
// add to their account. No session is issued.
func (s *appleSignIn) CompleteMobileConnect(ctx context.Context, request appleMobileSignInRequest) (domainidentity.Identity, error) {
	identity, err := s.CompleteMobileIdentity(ctx, request)
	if err != nil {
		return domainidentity.Identity{}, err
	}

	return appleConnectIdentity(identity), nil
}

// CompleteMobileIdentity verifies a native Apple credential against the raw
// nonce the app kept, then exchanges its code for the refresh token the identity
// stores.
func (s *appleSignIn) CompleteMobileIdentity(ctx context.Context, request appleMobileSignInRequest) (applegateway.Identity, error) {
	identity, err := s.provider.CompleteNativeSignIn(ctx, applegateway.NativeSignInInput{
		Code:          request.AuthorizationCode,
		IdentityToken: request.IdentityToken,
		RawNonce:      request.Nonce,
	})
	if err != nil {
		return applegateway.Identity{}, fmt.Errorf("verify apple identity token: %w", err)
	}

	return identity, nil
}

func (s *appleSignIn) successURL(webState string, sessionToken string) string {
	target := s.successRedirect
	if webState != "" {
		target = appendRedirectQuery(target, "state", webState)
	}
	return appendRedirectQuery(target, "sessionToken", sessionToken)
}

func (s *appleSignIn) failureURL(errorCode string) string {
	return appendRedirectQuery(s.failureRedirect, "error", errorCode)
}
