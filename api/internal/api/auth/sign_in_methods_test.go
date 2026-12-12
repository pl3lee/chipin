package auth

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/danielgtaylor/huma/v2"
	"github.com/danielgtaylor/huma/v2/adapters/humachi"
	"github.com/go-chi/chi/v5"
	"github.com/google/go-cmp/cmp"
	"github.com/google/uuid"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"

	sharedapi "github.com/pl3lee/chipin/api/internal/api/shared"
	"github.com/pl3lee/chipin/api/internal/config"
	domainidentity "github.com/pl3lee/chipin/api/internal/domain/identity"
	domainoauth "github.com/pl3lee/chipin/api/internal/domain/oauth"
	domainsession "github.com/pl3lee/chipin/api/internal/domain/session"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	applegateway "github.com/pl3lee/chipin/api/internal/gateway/apple"
	authservice "github.com/pl3lee/chipin/api/internal/service/auth"
	signinmethodservice "github.com/pl3lee/chipin/api/internal/service/signinmethod"
)

var (
	signInMethodUserID   = uuid.MustParse("0195df03-b401-7000-8000-0000000f0001")
	signInMethodIntentID = uuid.MustParse("0195df03-b401-7000-8000-0000000f0002")
	signInMethodSession  = domainsession.Session{ID: uuid.MustParse("0195df03-b401-7000-8000-0000000f0003"), UserID: signInMethodUserID}
	signInMethodUser     = domainuser.User{ID: signInMethodUserID, Name: "Alex", Email: "alex@example.com"}
)

// appleOffered is a gateway whose Configured() follows the test's intent: these
// tests say "this server offers Apple" by setting AppleKeyID. What decides the
// list in a real server is covered where the server builds its gateway.
type appleOffered bool

func (o appleOffered) Configured() bool { return bool(o) }

type signInMethodHandler struct {
	authService   *sharedapi.AuthServiceMock
	appleSignIn   *appleSignInProtocolMock
	googleSignIn  *googleSignInProtocolMock
	signInMethods *SignInMethodServiceMock
}

// agentToken is an OAuth access token a signed-in client presents where a browser
// session is required.
const agentToken = domainoauth.AccessTokenPrefix + "test"

func newSignInMethodHandler(t *testing.T, cfg config.Config) (http.Handler, signInMethodHandler) {
	t.Helper()

	parts := signInMethodHandler{
		authService:   sharedapi.NewAuthServiceMock(t),
		appleSignIn:   newAppleSignInProtocolMock(t),
		googleSignIn:  newGoogleSignInProtocolMock(t),
		signInMethods: NewSignInMethodServiceMock(t),
	}
	parts.authService.EXPECT().
		Authenticate(mock.Anything, authservice.AuthenticateInput{SessionToken: "session-token"}).
		Return(authservice.AuthenticateOutput{Session: signInMethodSession, User: signInMethodUser}, nil).
		Maybe()
	parts.authService.EXPECT().
		Authenticate(mock.Anything, authservice.AuthenticateInput{AccessToken: agentToken}).
		Return(authservice.AuthenticateOutput{Grant: domainoauth.Grant{
			ID:     uuid.MustParse("0195df03-b401-7000-8000-0000000f0004"),
			UserID: signInMethodUserID,
			Scopes: domainoauth.AllScopes(),
		}}, nil).
		Maybe()

	router := chi.NewRouter()
	api := humachi.New(router, huma.DefaultConfig("ChipIn API", "0.1.0"))
	registerRoutes(api, Handler{
		appleProvider: appleOffered(cfg.AppleKeyID != ""),
		appleSignIn:   parts.appleSignIn,
		authService:   parts.authService,
		config:        cfg,
		googleSignIn:  parts.googleSignIn,
		signInMethods: parts.signInMethods,
	})

	return router, parts
}

func offeredConfig() config.Config {
	return config.Config{
		AppEnv:                    "test",
		AppleBundleID:             "app.chipin.mobile",
		AppleKeyID:                "KEY1234567",
		ApplePrivateKey:           "private-key",
		AppleRedirectURL:          "https://chipin.example.test/v1/auth/apple/callback",
		AppleServicesID:           "app.chipin.web",
		AppleTeamID:               "TEAM123456",
		E2EAuthSecret:             "unit-secret",
		GoogleAuthFailureRedirect: "https://chipin.example.test/auth/callback",
	}
}

func stringPointer(value string) *string {
	return &value
}

func requestJSON(t *testing.T, handler http.Handler, method string, path string, body any, out any, headers map[string]string) *http.Response {
	t.Helper()

	var reader io.Reader
	if body != nil {
		payload, err := json.Marshal(body)
		require.NoError(t, err)
		reader = bytes.NewReader(payload)
	}

	request := httptest.NewRequest(method, path, reader)
	request.Header.Set("Content-Type", "application/json")
	for key, value := range headers {
		request.Header.Set(key, value)
	}

	recorder := httptest.NewRecorder()
	handler.ServeHTTP(recorder, request)
	response := recorder.Result()
	if out != nil {
		defer func() { require.NoError(t, response.Body.Close()) }()
		require.NoError(t, json.NewDecoder(response.Body).Decode(out))
	}

	return response
}

func decodeError(t *testing.T, response *http.Response) sharedapi.ErrorModel {
	t.Helper()

	defer func() { require.NoError(t, response.Body.Close()) }()

	var body sharedapi.ErrorModel
	require.NoError(t, json.NewDecoder(response.Body).Decode(&body))

	return body
}

var sessionHeaders = map[string]string{"Authorization": "Bearer session-token"}

func TestSignInMethodsListNamesOnlyTheProvidersTheServerOffers(t *testing.T) {
	t.Parallel()

	cfg := offeredConfig()
	// The server has no Apple settings, so Apple is not offered even though the
	// person holds an Apple identity.
	cfg.AppleKeyID = ""
	handler, parts := newSignInMethodHandler(t, cfg)

	parts.signInMethods.EXPECT().
		ListSignInMethods(mock.Anything, signinmethodservice.ListSignInMethodsInput{UserID: signInMethodUserID}).
		Return(signinmethodservice.ListSignInMethodsOutput{Methods: []domainidentity.SignInMethod{
			{Provider: domainidentity.ProviderGoogle, Email: "alex@example.com"},
			{Provider: domainidentity.ProviderApple, Email: "hidden@privaterelay.appleid.com", IsPrivateEmail: true},
		}}, nil)

	var body ListSignInMethodsResponseBody
	resp := requestJSON(t, handler, http.MethodGet, "/v1/me/sign-in-methods", nil, &body, sessionHeaders)
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.Empty(t, cmp.Diff(ListSignInMethodsResponseBody{Methods: []SignInMethodBody{{
		Connected:      true,
		Email:          stringPointer("alex@example.com"),
		IsPrivateEmail: false,
		Provider:       "google",
	}}}, body))
}

func TestSignInMethodsListShowsHiddenAppleAddresses(t *testing.T) {
	t.Parallel()

	handler, parts := newSignInMethodHandler(t, offeredConfig())
	parts.signInMethods.EXPECT().
		ListSignInMethods(mock.Anything, signinmethodservice.ListSignInMethodsInput{UserID: signInMethodUserID}).
		Return(signinmethodservice.ListSignInMethodsOutput{Methods: []domainidentity.SignInMethod{
			{Provider: domainidentity.ProviderGoogle, Email: "alex@example.com"},
			{Provider: domainidentity.ProviderApple, Email: "hidden@privaterelay.appleid.com", IsPrivateEmail: true},
		}}, nil)

	var body ListSignInMethodsResponseBody
	resp := requestJSON(t, handler, http.MethodGet, "/v1/me/sign-in-methods", nil, &body, sessionHeaders)
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.Empty(t, cmp.Diff(ListSignInMethodsResponseBody{Methods: []SignInMethodBody{
		{Connected: true, Email: stringPointer("alex@example.com"), Provider: "google"},
		{Connected: true, Email: stringPointer("hidden@privaterelay.appleid.com"), IsPrivateEmail: true, Provider: "apple"},
	}}, body))
}

func TestSignInMethodsRefuseAnAgentTokenWithSessionRequired(t *testing.T) {
	t.Parallel()

	handler, _ := newSignInMethodHandler(t, offeredConfig())

	resp := requestJSON(t, handler, http.MethodGet, "/v1/me/sign-in-methods", nil, nil, map[string]string{"Authorization": "Bearer " + agentToken})
	require.Equal(t, http.StatusForbidden, resp.StatusCode)
	require.Empty(t, cmp.Diff(sharedapi.ErrorModel{
		Detail: "managing sign-in methods needs a browser session",
		Key:    sharedapi.ErrorKeySessionRequired,
		Status: http.StatusForbidden,
		Title:  "Forbidden",
	}, decodeError(t, resp)))
}

func TestSignInMethodsRefuseTheReviewPerson(t *testing.T) {
	t.Parallel()

	handler, parts := newSignInMethodHandler(t, offeredConfig())
	parts.signInMethods.EXPECT().
		ListSignInMethods(mock.Anything, mock.Anything).
		Return(signinmethodservice.ListSignInMethodsOutput{}, domainidentity.ErrSignInMethodsNotAvailable)

	resp := requestJSON(t, handler, http.MethodGet, "/v1/me/sign-in-methods", nil, nil, sessionHeaders)
	require.Equal(t, http.StatusForbidden, resp.StatusCode)
	require.Empty(t, cmp.Diff(sharedapi.ErrorModel{
		Detail: "sign-in methods are not available for this person",
		Key:    sharedapi.ErrorKeyNotAvailable,
		Status: http.StatusForbidden,
		Title:  "Forbidden",
	}, decodeError(t, resp)))
}

func TestSignInMethodsConnectReturnsTheProviderStartURL(t *testing.T) {
	t.Parallel()

	handler, parts := newSignInMethodHandler(t, offeredConfig())
	parts.signInMethods.EXPECT().
		StartConnect(mock.Anything, signinmethodservice.StartConnectInput{
			AppState:    "app-state",
			AppRedirect: "chipin://sign-in",
			Provider:    domainidentity.ProviderApple,
			UserID:      signInMethodUserID,
		}).
		Return(signinmethodservice.StartConnectOutput{Intent: domainidentity.ConnectIntent{
			AppRedirect: "chipin://sign-in",
			AppState:    "app-state",
			ID:          signInMethodIntentID,
			Provider:    domainidentity.ProviderApple,
			UserID:      signInMethodUserID,
		}}, nil)
	parts.appleSignIn.EXPECT().
		BeginConnect(connectStart{intent: connectRequest{
			intentID:    signInMethodIntentID,
			provider:    domainidentity.ProviderApple,
			appRedirect: "chipin://sign-in",
			appState:    "app-state",
		}}).
		Return("https://appleid.example.test/auth/authorize").
		Once()

	var body StartSignInMethodConnectResponseBody
	resp := requestJSON(t, handler, http.MethodPost, "/v1/me/sign-in-methods/apple/connect", StartSignInMethodConnectRequestBody{
		RedirectURI: "chipin://sign-in",
		State:       "app-state",
	}, &body, sessionHeaders)
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.Empty(t, cmp.Diff(StartSignInMethodConnectResponseBody{StartURL: "https://appleid.example.test/auth/authorize"}, body))
}

func TestSignInMethodsConnectRefusesAProviderTheServerDoesNotOffer(t *testing.T) {
	t.Parallel()

	cfg := offeredConfig()
	cfg.AppleKeyID = ""
	handler, _ := newSignInMethodHandler(t, cfg)

	resp := requestJSON(t, handler, http.MethodPost, "/v1/me/sign-in-methods/apple/connect", StartSignInMethodConnectRequestBody{}, nil, sessionHeaders)
	require.Equal(t, http.StatusForbidden, resp.StatusCode)
	require.Empty(t, cmp.Diff(sharedapi.ErrorModel{
		Detail: "this server does not offer that sign-in method",
		Key:    sharedapi.ErrorKeyNotAvailable,
		Status: http.StatusForbidden,
		Title:  "Forbidden",
	}, decodeError(t, resp)))
}

func TestSignInMethodsConnectRefusesAWebRedirect(t *testing.T) {
	t.Parallel()

	handler, _ := newSignInMethodHandler(t, offeredConfig())

	resp := requestJSON(t, handler, http.MethodPost, "/v1/me/sign-in-methods/google/connect", StartSignInMethodConnectRequestBody{
		RedirectURI: "https://evil.example.test/steal",
	}, nil, sessionHeaders)
	require.Equal(t, http.StatusUnprocessableEntity, resp.StatusCode)
	require.Empty(t, cmp.Diff(sharedapi.ErrorModel{
		Detail: "redirect_uri must use the chipin: scheme",
		Key:    sharedapi.ErrorKeyInvalidRequest,
		Status: http.StatusUnprocessableEntity,
		Title:  "Unprocessable Entity",
	}, decodeError(t, resp)))
}

func TestSignInMethodsDisconnectKeepsTheLastMethodRefusal(t *testing.T) {
	t.Parallel()

	handler, parts := newSignInMethodHandler(t, offeredConfig())
	parts.signInMethods.EXPECT().
		Disconnect(mock.Anything, signinmethodservice.DisconnectInput{Provider: domainidentity.ProviderGoogle, UserID: signInMethodUserID}).
		Return(signinmethodservice.DisconnectOutput{}, domainidentity.ErrLastSignInMethod)

	resp := requestJSON(t, handler, http.MethodDelete, "/v1/me/sign-in-methods/google", nil, nil, sessionHeaders)
	require.Equal(t, http.StatusConflict, resp.StatusCode)
	require.Empty(t, cmp.Diff(sharedapi.ErrorModel{
		Detail: "this is the person's last sign-in method",
		Key:    sharedapi.ErrorKeyLastSignInMethod,
		Status: http.StatusConflict,
		Title:  "Conflict",
	}, decodeError(t, resp)))
}

func TestSignInMethodsDisconnectRemovesTheProvider(t *testing.T) {
	t.Parallel()

	handler, parts := newSignInMethodHandler(t, offeredConfig())
	parts.signInMethods.EXPECT().
		Disconnect(mock.Anything, signinmethodservice.DisconnectInput{Provider: domainidentity.ProviderApple, UserID: signInMethodUserID}).
		Return(signinmethodservice.DisconnectOutput{Method: domainidentity.SignInMethod{Provider: domainidentity.ProviderApple}}, nil)

	resp := requestJSON(t, handler, http.MethodDelete, "/v1/me/sign-in-methods/apple", nil, nil, sessionHeaders)
	require.Equal(t, http.StatusNoContent, resp.StatusCode)
}

func TestSignInMethodsFinishAddsTheHeldIdentity(t *testing.T) {
	t.Parallel()

	handler, parts := newSignInMethodHandler(t, offeredConfig())
	parts.signInMethods.EXPECT().
		FinishConnect(mock.Anything, signinmethodservice.FinishConnectInput{Code: "connect-code", UserID: signInMethodUserID}).
		Return(signinmethodservice.FinishConnectOutput{}, nil)

	resp := requestJSON(t, handler, http.MethodPost, "/v1/me/sign-in-methods/connect/finish", FinishSignInMethodConnectRequestBody{
		Code: "connect-code",
	}, nil, sessionHeaders)
	require.Equal(t, http.StatusNoContent, resp.StatusCode)
}

func TestSignInMethodsFinishRefusesAnotherPersonsCode(t *testing.T) {
	t.Parallel()

	handler, parts := newSignInMethodHandler(t, offeredConfig())
	parts.signInMethods.EXPECT().
		FinishConnect(mock.Anything, mock.Anything).
		Return(signinmethodservice.FinishConnectOutput{}, domainidentity.ErrConnectNotYours)

	resp := requestJSON(t, handler, http.MethodPost, "/v1/me/sign-in-methods/connect/finish", FinishSignInMethodConnectRequestBody{
		Code: "connect-code",
	}, nil, sessionHeaders)
	require.Equal(t, http.StatusForbidden, resp.StatusCode)
	require.Empty(t, cmp.Diff(sharedapi.ErrorModel{
		Detail: "that connect belongs to another person",
		Key:    sharedapi.ErrorKeyConnectMismatch,
		Status: http.StatusForbidden,
		Title:  "Forbidden",
	}, decodeError(t, resp)))
}

func TestSignInMethodsFinishRefusesAnExpiredCode(t *testing.T) {
	t.Parallel()

	handler, parts := newSignInMethodHandler(t, offeredConfig())
	parts.signInMethods.EXPECT().
		FinishConnect(mock.Anything, mock.Anything).
		Return(signinmethodservice.FinishConnectOutput{}, domainidentity.ErrConnectGrantNotFound)

	resp := requestJSON(t, handler, http.MethodPost, "/v1/me/sign-in-methods/connect/finish", FinishSignInMethodConnectRequestBody{
		Code: "connect-code",
	}, nil, sessionHeaders)
	require.Equal(t, http.StatusGone, resp.StatusCode)
	require.Empty(t, cmp.Diff(sharedapi.ErrorModel{
		Detail: "that connect expired or was already used",
		Key:    sharedapi.ErrorKeyConnectExpired,
		Status: http.StatusGone,
		Title:  "Gone",
	}, decodeError(t, resp)))
}

func TestSignInMethodsFinishRefusesAnAgentToken(t *testing.T) {
	t.Parallel()

	handler, _ := newSignInMethodHandler(t, offeredConfig())

	resp := requestJSON(t, handler, http.MethodPost, "/v1/me/sign-in-methods/connect/finish", FinishSignInMethodConnectRequestBody{
		Code: "connect-code",
	}, nil, map[string]string{"Authorization": "Bearer " + agentToken})
	require.Equal(t, http.StatusForbidden, resp.StatusCode)
	require.Equal(t, sharedapi.ErrorKeySessionRequired, decodeError(t, resp).Key)
}

func TestAppleSignInMethodConnectAddsTheVerifiedIdentity(t *testing.T) {
	t.Parallel()

	handler, parts := newSignInMethodHandler(t, offeredConfig())
	parts.appleSignIn.EXPECT().
		CompleteMobileConnect(mock.Anything, appleMobileSignInRequest{
			AuthorizationCode: "authorization-code",
			IdentityToken:     "identity-token",
			Nonce:             "raw-nonce",
		}).
		Return(domainidentity.Identity{
			Provider:     domainidentity.ProviderApple,
			Subject:      "apple-subject",
			RefreshToken: "refresh-token",
		}, nil)
	parts.signInMethods.EXPECT().
		Connect(mock.Anything, signinmethodservice.ConnectInput{
			UserID: signInMethodUserID,
			Identity: domainidentity.Identity{
				Provider:     domainidentity.ProviderApple,
				Subject:      "apple-subject",
				RefreshToken: "refresh-token",
			},
		}).
		Return(signinmethodservice.ConnectOutput{}, nil)

	resp := requestJSON(t, handler, http.MethodPost, "/v1/me/sign-in-methods/apple/mobile", AppleSignInMethodConnectRequestBody{
		AuthorizationCode: "authorization-code",
		IdentityToken:     "identity-token",
		Nonce:             "raw-nonce",
	}, nil, sessionHeaders)
	require.Equal(t, http.StatusNoContent, resp.StatusCode)
}

func TestAppleSignInMethodConnectRefusesABadCredential(t *testing.T) {
	t.Parallel()

	handler, parts := newSignInMethodHandler(t, offeredConfig())
	parts.appleSignIn.EXPECT().
		CompleteMobileConnect(mock.Anything, mock.Anything).
		Return(domainidentity.Identity{}, applegateway.ErrInvalidNonce)

	resp := requestJSON(t, handler, http.MethodPost, "/v1/me/sign-in-methods/apple/mobile", AppleSignInMethodConnectRequestBody{
		AuthorizationCode: "authorization-code",
		IdentityToken:     "identity-token",
		Nonce:             "wrong-nonce",
	}, nil, sessionHeaders)
	require.Equal(t, http.StatusUnprocessableEntity, resp.StatusCode)
	require.Empty(t, cmp.Diff(sharedapi.ErrorModel{
		Detail: "apple did not accept that sign-in",
		Key:    sharedapi.ErrorKeyInvalidCredentials,
		Status: http.StatusUnprocessableEntity,
		Title:  "Unprocessable Entity",
	}, decodeError(t, resp)))
}
