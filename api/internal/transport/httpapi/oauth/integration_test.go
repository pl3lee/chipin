//go:build integration
// +build integration

package oauth_test

import (
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"

	"github.com/google/go-cmp/cmp"
	domainoauth "github.com/pl3lee/chipin/api/internal/domain/oauth"
	"github.com/pl3lee/chipin/api/internal/transport/httpapi/apitest"
	sharedapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/shared"
	"github.com/stretchr/testify/require"
)

const (
	testClientName  = "Claude Code"
	testRedirectURI = "https://claude.ai/callback"
	testVerifier    = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"
)

type registeredClient struct {
	ClientID         string   `json:"client_id"`
	ClientName       string   `json:"client_name"`
	RedirectURIs     []string `json:"redirect_uris"`
	GrantTypes       []string `json:"grant_types"`
	TokenAuthMethod  string   `json:"token_endpoint_auth_method"`
	ClientIDIssuedAt int64    `json:"client_id_issued_at"`
}

type tokenResponse struct {
	AccessToken  string `json:"access_token"`
	TokenType    string `json:"token_type"`
	ExpiresIn    int    `json:"expires_in"`
	RefreshToken string `json:"refresh_token"`
	Scope        string `json:"scope"`
}

type oauthError struct {
	Error       string `json:"error"`
	Description string `json:"error_description"`
}

type decisionResponse struct {
	RedirectTo string `json:"redirect_to"`
}

func noRedirectClient() *http.Client {
	return &http.Client{
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
	}
}

func codeChallenge(verifier string) string {
	sum := sha256.Sum256([]byte(verifier))
	return base64.RawURLEncoding.EncodeToString(sum[:])
}

func form(values url.Values) (string, string) {
	return "application/x-www-form-urlencoded", values.Encode()
}

func registerDeviceClient(t *testing.T, server *apitest.Server, name string) registeredClient {
	t.Helper()

	var body registeredClient
	resp := server.RequestJSON(t, nil, http.MethodPost, "/oauth2/register", map[string]any{
		"client_name": name,
		"grant_types": []string{domainoauth.GrantTypeDeviceCode, domainoauth.GrantTypeRefreshToken},
	}, &body)
	require.Equal(t, http.StatusCreated, resp.StatusCode)
	require.True(t, strings.HasPrefix(body.ClientID, domainoauth.ClientIDPrefix))

	return body
}

func registerClient(t *testing.T, server *apitest.Server, name string, redirectURIs []string) registeredClient {
	t.Helper()

	var body registeredClient
	resp := server.RequestJSON(t, nil, http.MethodPost, "/oauth2/register", map[string]any{
		"client_name":   name,
		"redirect_uris": redirectURIs,
	}, &body)
	require.Equal(t, http.StatusCreated, resp.StatusCode)
	require.True(t, strings.HasPrefix(body.ClientID, domainoauth.ClientIDPrefix))
	require.Equal(t, name, body.ClientName)
	require.Equal(t, "none", body.TokenAuthMethod)

	return body
}

// authorizeURL is the browser's first step: a refusal is a 302 to the web page or
// back to the client, never a body.
func authorizeURL(clientID string, redirectURI string, state string) string {
	return "/oauth2/authorize?" + url.Values{
		"response_type":         {"code"},
		"client_id":             {clientID},
		"redirect_uri":          {redirectURI},
		"code_challenge":        {codeChallenge(testVerifier)},
		"code_challenge_method": {"S256"},
		"scope":                 {"api.read api.write"},
		"state":                 {state},
	}.Encode()
}

func requestIDFrom(t *testing.T, location string) string {
	t.Helper()

	parsed, err := url.Parse(location)
	require.NoError(t, err)
	requestID := parsed.Query().Get("request")
	require.NotEmpty(t, requestID, "redirect location %q carries no request id", location)

	return requestID
}

func decide(t *testing.T, client *apitest.Client, requestID string, approve bool) decisionResponse {
	t.Helper()

	var body decisionResponse
	resp := client.RequestJSON(t, http.MethodPost, "/v1/oauth/authorization-requests/"+requestID+"/decision", map[string]bool{"approve": approve}, &body)
	require.Equal(t, http.StatusOK, resp.StatusCode)

	return body
}

func tokenRequest(t *testing.T, server *apitest.Server, values url.Values) (*http.Response, tokenResponse, oauthError) {
	t.Helper()

	contentType, payload := form(values)
	resp := server.RequestRaw(t, nil, http.MethodPost, "/oauth2/token", strings.NewReader(payload),
		apitest.WithHeader("Content-Type", contentType))

	var tokens tokenResponse
	var failure oauthError
	if resp.StatusCode == http.StatusOK {
		require.NoError(t, json.NewDecoder(resp.Body).Decode(&tokens))
	} else {
		require.NoError(t, json.NewDecoder(resp.Body).Decode(&failure))
	}
	require.NoError(t, resp.Body.Close())

	return resp, tokens, failure
}

func exchangeCode(t *testing.T, server *apitest.Server, client registeredClient, code string) tokenResponse {
	t.Helper()

	resp, tokens, failure := tokenRequest(t, server, url.Values{
		"grant_type":    {"authorization_code"},
		"code":          {code},
		"client_id":     {client.ClientID},
		"redirect_uri":  {client.RedirectURIs[0]},
		"code_verifier": {testVerifier},
	})
	require.Equal(t, http.StatusOK, resp.StatusCode, "token error %q: %s", failure.Error, failure.Description)

	return tokens
}

func codeFromRedirect(t *testing.T, redirectTo string) string {
	t.Helper()

	parsed, err := url.Parse(redirectTo)
	require.NoError(t, err)
	code := parsed.Query().Get("code")
	require.NotEmpty(t, code, "redirect %q carries no code", redirectTo)

	return code
}

// connectAgent drives the whole code flow and returns the token pair.
func connectAgent(t *testing.T, server *apitest.Server, client *apitest.Client, redirectURI string) (registeredClient, tokenResponse) {
	t.Helper()

	registered := registerClient(t, server, testClientName, []string{redirectURI})
	resp := server.RequestRaw(t, noRedirectClient(), http.MethodGet, authorizeURL(registered.ClientID, redirectURI, "state-1"), nil)
	require.Equal(t, http.StatusFound, resp.StatusCode)
	require.NoError(t, resp.Body.Close())

	decided := decide(t, client, requestIDFrom(t, resp.Header.Get("Location")), true)
	tokens := exchangeCode(t, server, registered, codeFromRedirect(t, decided.RedirectTo))

	return registered, tokens
}

func TestOAuthCodeFlowConnectsAnAgentAndRotatesItsRefreshToken(t *testing.T) {
	t.Parallel()

	server := apitest.NewServer(t)
	client := server.NewAuthenticatedClient(t, "alex@example.com", "Alex Rivera")

	registered, tokens := connectAgent(t, server, client, testRedirectURI)
	require.Equal(t, "Bearer", tokens.TokenType)
	require.Equal(t, 3600, tokens.ExpiresIn)
	require.Equal(t, "api.read api.write", tokens.Scope)
	require.True(t, strings.HasPrefix(tokens.AccessToken, domainoauth.AccessTokenPrefix))
	require.True(t, strings.HasPrefix(tokens.RefreshToken, domainoauth.RefreshTokenPrefix))

	// The token is an agent request: /v1/me answers and activity records it.
	var me struct {
		ID string `json:"id"`
	}
	resp := server.RequestJSON(t, nil, http.MethodGet, "/v1/me", nil, &me, apitest.WithHeader("Authorization", "Bearer "+tokens.AccessToken))
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.Equal(t, client.UserID, me.ID)

	// A refresh rotates: the new pair works, the old refresh token does not.
	resp, rotated, failure := tokenRequest(t, server, url.Values{
		"grant_type":    {"refresh_token"},
		"refresh_token": {tokens.RefreshToken},
		"client_id":     {registered.ClientID},
	})
	require.Equal(t, http.StatusOK, resp.StatusCode, "refresh error %q: %s", failure.Error, failure.Description)
	require.NotEqual(t, tokens.RefreshToken, rotated.RefreshToken)
	require.NotEqual(t, tokens.AccessToken, rotated.AccessToken)

	// Presenting the rotated token again is a leak: the whole grant goes.
	resp, _, failure = tokenRequest(t, server, url.Values{
		"grant_type":    {"refresh_token"},
		"refresh_token": {tokens.RefreshToken},
		"client_id":     {registered.ClientID},
	})
	require.Equal(t, http.StatusBadRequest, resp.StatusCode)
	require.Equal(t, "invalid_grant", failure.Error)

	for _, token := range []string{rotated.AccessToken, rotated.RefreshToken} {
		var problem sharedapi.ErrorModel
		path := "/v1/me"
		values := url.Values{}
		if domainoauth.IsRefreshToken(token) {
			path = "/oauth2/token"
			values = url.Values{"grant_type": {"refresh_token"}, "refresh_token": {token}, "client_id": {registered.ClientID}}
			contentType, payload := form(values)
			resp = server.RequestRaw(t, nil, http.MethodPost, path, strings.NewReader(payload), apitest.WithHeader("Content-Type", contentType))
			require.Equal(t, http.StatusBadRequest, resp.StatusCode)
			require.NoError(t, resp.Body.Close())
			continue
		}
		resp = server.RequestJSON(t, nil, http.MethodGet, path, nil, &problem, apitest.WithHeader("Authorization", "Bearer "+token))
		require.Equal(t, http.StatusUnauthorized, resp.StatusCode)
		require.Equal(t, sharedapi.ErrorKeyInvalidCredentials, problem.Key)
	}
}

func TestOAuthAuthorizeRefusesWhatItCannotTrust(t *testing.T) {
	t.Parallel()

	server := apitest.NewServer(t)
	redirectClient := noRedirectClient()

	// An unknown client is never redirected to: the browser lands on the web page.
	resp := server.RequestRaw(t, redirectClient, http.MethodGet, authorizeURL("cic_unknown", testRedirectURI, "state-1"), nil)
	require.Equal(t, http.StatusFound, resp.StatusCode)
	require.NoError(t, resp.Body.Close())
	location := resp.Header.Get("Location")
	require.NotContains(t, location, testRedirectURI)
	require.Contains(t, location, "error=invalid_request")

	// A redirect URI the client never registered is refused the same way.
	registered := registerClient(t, server, testClientName, []string{testRedirectURI})
	resp = server.RequestRaw(t, redirectClient, http.MethodGet, authorizeURL(registered.ClientID, "https://elsewhere.example/callback", "state-1"), nil)
	require.Equal(t, http.StatusFound, resp.StatusCode)
	require.NoError(t, resp.Body.Close())
	require.NotContains(t, resp.Header.Get("Location"), "elsewhere.example")

	// A missing PKCE challenge goes back to the client with the error and state.
	parsed, err := url.Parse(authorizeURL(registered.ClientID, testRedirectURI, "state-7"))
	require.NoError(t, err)
	query := parsed.Query()
	query.Del("code_challenge")
	parsed.RawQuery = query.Encode()
	resp = server.RequestRaw(t, redirectClient, http.MethodGet, parsed.String(), nil)
	require.Equal(t, http.StatusFound, resp.StatusCode)
	require.NoError(t, resp.Body.Close())
	target, err := url.Parse(resp.Header.Get("Location"))
	require.NoError(t, err)
	require.Equal(t, "invalid_request", target.Query().Get("error"))
	require.Equal(t, "state-7", target.Query().Get("state"))

	// A scope ChipIn does not know is refused before the person is asked.
	parsed, err = url.Parse(authorizeURL(registered.ClientID, testRedirectURI, "state-8"))
	require.NoError(t, err)
	query = parsed.Query()
	query.Set("scope", "api.admin")
	parsed.RawQuery = query.Encode()
	resp = server.RequestRaw(t, redirectClient, http.MethodGet, parsed.String(), nil)
	require.Equal(t, http.StatusFound, resp.StatusCode)
	require.NoError(t, resp.Body.Close())
	target, err = url.Parse(resp.Header.Get("Location"))
	require.NoError(t, err)
	require.Equal(t, "invalid_scope", target.Query().Get("error"))
}

func TestOAuthDeniedConsentRedirectsWithAccessDenied(t *testing.T) {
	t.Parallel()

	server := apitest.NewServer(t)
	client := server.NewAuthenticatedClient(t, "alex@example.com", "Alex Rivera")
	registered := registerClient(t, server, testClientName, []string{testRedirectURI})

	resp := server.RequestRaw(t, noRedirectClient(), http.MethodGet, authorizeURL(registered.ClientID, testRedirectURI, "state-2"), nil)
	require.Equal(t, http.StatusFound, resp.StatusCode)
	require.NoError(t, resp.Body.Close())

	decided := decide(t, client, requestIDFrom(t, resp.Header.Get("Location")), false)
	target, err := url.Parse(decided.RedirectTo)
	require.NoError(t, err)
	require.Equal(t, "access_denied", target.Query().Get("error"))
	require.Equal(t, "state-2", target.Query().Get("state"))
	require.Empty(t, target.Query().Get("code"))
}

func TestOAuthAuthorizationCodeIsSingleUse(t *testing.T) {
	t.Parallel()

	server := apitest.NewServer(t)
	client := server.NewAuthenticatedClient(t, "alex@example.com", "Alex Rivera")
	registered := registerClient(t, server, testClientName, []string{testRedirectURI})

	resp := server.RequestRaw(t, noRedirectClient(), http.MethodGet, authorizeURL(registered.ClientID, testRedirectURI, "state-3"), nil)
	require.Equal(t, http.StatusFound, resp.StatusCode)
	require.NoError(t, resp.Body.Close())
	decided := decide(t, client, requestIDFrom(t, resp.Header.Get("Location")), true)
	code := codeFromRedirect(t, decided.RedirectTo)

	first := exchangeCode(t, server, registered, code)

	resp2, _, failure := tokenRequest(t, server, url.Values{
		"grant_type":    {"authorization_code"},
		"code":          {code},
		"client_id":     {registered.ClientID},
		"redirect_uri":  {testRedirectURI},
		"code_verifier": {testVerifier},
	})
	require.Equal(t, http.StatusBadRequest, resp2.StatusCode)
	require.Equal(t, "invalid_grant", failure.Error)

	// The reused code revoked the grant the first exchange produced.
	var problem sharedapi.ErrorModel
	resp3 := server.RequestJSON(t, nil, http.MethodGet, "/v1/me", nil, &problem, apitest.WithHeader("Authorization", "Bearer "+first.AccessToken))
	require.Equal(t, http.StatusUnauthorized, resp3.StatusCode)
}

func TestOAuthTokenRefusesAForeignResourceWithoutConsumingTheCode(t *testing.T) {
	t.Parallel()

	server := apitest.NewServer(t)
	client := server.NewAuthenticatedClient(t, "alex@example.com", "Alex Rivera")
	registered := registerClient(t, server, testClientName, []string{testRedirectURI})

	resp := server.RequestRaw(t, noRedirectClient(), http.MethodGet, authorizeURL(registered.ClientID, testRedirectURI, "state-1"), nil)
	require.Equal(t, http.StatusFound, resp.StatusCode)
	require.NoError(t, resp.Body.Close())
	decided := decide(t, client, requestIDFrom(t, resp.Header.Get("Location")), true)
	code := codeFromRedirect(t, decided.RedirectTo)

	refused, _, failure := tokenRequest(t, server, url.Values{
		"grant_type":    {"authorization_code"},
		"code":          {code},
		"client_id":     {registered.ClientID},
		"redirect_uri":  {testRedirectURI},
		"code_verifier": {testVerifier},
		"resource":      {"https://other.example"},
	})
	require.Equal(t, http.StatusBadRequest, refused.StatusCode)
	require.Equal(t, "invalid_target", failure.Error)

	// A refused target is checked before the code is read, so the approval is
	// still good for a request that names this server.
	tokens := exchangeCode(t, server, registered, code)
	require.True(t, strings.HasPrefix(tokens.AccessToken, domainoauth.AccessTokenPrefix))
}

func TestOAuthDeviceFlowApprovesAPollingClient(t *testing.T) {
	t.Parallel()

	server := apitest.NewServer(t)
	client := server.NewAuthenticatedClient(t, "alex@example.com", "Alex Rivera")
	registered := registerDeviceClient(t, server, testClientName)

	// Device clients may name no redirect URI.
	contentType, payload := form(url.Values{
		"client_id": {registered.ClientID},
		"scope":     {"api.read"},
	})
	var device struct {
		DeviceCode              string `json:"device_code"`
		UserCode                string `json:"user_code"`
		VerificationURI         string `json:"verification_uri"`
		VerificationURIComplete string `json:"verification_uri_complete"`
		ExpiresIn               int    `json:"expires_in"`
		Interval                int    `json:"interval"`
	}
	resp := server.RequestRaw(t, nil, http.MethodPost, "/oauth2/device_authorization", strings.NewReader(payload), apitest.WithHeader("Content-Type", contentType))
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.NoError(t, json.NewDecoder(resp.Body).Decode(&device))
	require.NoError(t, resp.Body.Close())
	require.Equal(t, 600, device.ExpiresIn)
	require.Equal(t, 5, device.Interval)
	require.Contains(t, device.VerificationURI, "/device")
	require.Contains(t, device.VerificationURIComplete, "user_code=")

	poll := url.Values{
		"grant_type":  {domainoauth.GrantTypeDeviceCode},
		"device_code": {device.DeviceCode},
		"client_id":   {registered.ClientID},
	}

	// Before the person decides the answer is authorization_pending; a second
	// poll inside the interval is told to slow down.
	pollResp, _, failure := tokenRequest(t, server, poll)
	require.Equal(t, http.StatusBadRequest, pollResp.StatusCode)
	require.Equal(t, "authorization_pending", failure.Error)
	pollResp, _, failure = tokenRequest(t, server, poll)
	require.Equal(t, http.StatusBadRequest, pollResp.StatusCode)
	require.Equal(t, "slow_down", failure.Error)

	// The person sees which client is asking and approves it.
	userCode := url.QueryEscape(device.UserCode)
	var view struct {
		UserCode string `json:"user_code"`
		Client   struct {
			Name string `json:"name"`
			Kind string `json:"kind"`
		} `json:"client"`
		Scopes []string `json:"scopes"`
	}
	resp = client.RequestJSON(t, http.MethodGet, "/v1/oauth/device-requests/"+userCode, nil, &view)
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.Equal(t, testClientName, view.Client.Name)
	require.Empty(t, cmp.Diff([]string{"api.read"}, view.Scopes))
	require.Equal(t, device.UserCode, view.UserCode)
	require.Contains(t, view.UserCode, "-", "the person reads the code with its dash")

	resp = client.RequestJSON(t, http.MethodPost, "/v1/oauth/device-requests/"+userCode+"/decision", map[string]bool{"approve": true}, nil)
	require.Equal(t, http.StatusNoContent, resp.StatusCode)

	pollResp, tokens, failure := tokenRequest(t, server, poll)
	require.Equal(t, http.StatusOK, pollResp.StatusCode, "token error %q: %s", failure.Error, failure.Description)
	require.Equal(t, "api.read", tokens.Scope)

	// The scope the person approved is what the token may do.
	resp = server.RequestJSON(t, nil, http.MethodGet, "/v1/me", nil, &struct{}{}, apitest.WithHeader("Authorization", "Bearer "+tokens.AccessToken))
	require.Equal(t, http.StatusOK, resp.StatusCode)
	resp = server.RequestJSON(t, nil, http.MethodPost, "/v1/groups", map[string]any{"name": "Lisbon", "kind": "trip"}, &struct{}{}, apitest.WithHeader("Authorization", "Bearer "+tokens.AccessToken))
	require.Equal(t, http.StatusForbidden, resp.StatusCode)
	require.Contains(t, resp.Header.Get("WWW-Authenticate"), "insufficient_scope")
}

func TestOAuthDeviceAuthorizationRefusesAClientWithoutTheDeviceGrant(t *testing.T) {
	t.Parallel()

	server := apitest.NewServer(t)
	registered := registerClient(t, server, testClientName, []string{testRedirectURI})

	contentType, payload := form(url.Values{"client_id": {registered.ClientID}})
	resp := server.RequestRaw(t, nil, http.MethodPost, "/oauth2/device_authorization", strings.NewReader(payload),
		apitest.WithHeader("Content-Type", contentType))
	require.Equal(t, http.StatusBadRequest, resp.StatusCode)

	var failure oauthError
	require.NoError(t, json.NewDecoder(resp.Body).Decode(&failure))
	require.NoError(t, resp.Body.Close())
	require.Equal(t, "unauthorized_client", failure.Error)
}

func TestOAuthDeviceFlowDenyAnswersAccessDenied(t *testing.T) {
	t.Parallel()

	server := apitest.NewServer(t)
	client := server.NewAuthenticatedClient(t, "alex@example.com", "Alex Rivera")
	registered := registerDeviceClient(t, server, testClientName)

	contentType, payload := form(url.Values{"client_id": {registered.ClientID}})
	var device struct {
		DeviceCode string `json:"device_code"`
		UserCode   string `json:"user_code"`
	}
	resp := server.RequestRaw(t, nil, http.MethodPost, "/oauth2/device_authorization", strings.NewReader(payload), apitest.WithHeader("Content-Type", contentType))
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.NoError(t, json.NewDecoder(resp.Body).Decode(&device))
	require.NoError(t, resp.Body.Close())

	userCode := url.QueryEscape(device.UserCode)
	resp = client.RequestJSON(t, http.MethodPost, "/v1/oauth/device-requests/"+userCode+"/decision", map[string]bool{"approve": false}, nil)
	require.Equal(t, http.StatusNoContent, resp.StatusCode)

	resp2, _, failure := tokenRequest(t, server, url.Values{
		"grant_type":  {domainoauth.GrantTypeDeviceCode},
		"device_code": {device.DeviceCode},
		"client_id":   {registered.ClientID},
	})
	require.Equal(t, http.StatusBadRequest, resp2.StatusCode)
	require.Equal(t, "access_denied", failure.Error)

	// A used or unknown code is not found on the person's side either.
	resp = client.RequestJSON(t, http.MethodGet, "/v1/oauth/device-requests/"+userCode, nil, &sharedapi.ErrorModel{})
	require.Equal(t, http.StatusNotFound, resp.StatusCode)
}

func TestOAuthDeviceUserCodeIsCaseAndSeparatorInsensitive(t *testing.T) {
	t.Parallel()

	server := apitest.NewServer(t)
	client := server.NewAuthenticatedClient(t, "alex@example.com", "Alex Rivera")
	registered := registerDeviceClient(t, server, testClientName)

	contentType, payload := form(url.Values{"client_id": {registered.ClientID}})
	var device struct {
		UserCode string `json:"user_code"`
	}
	resp := server.RequestRaw(t, nil, http.MethodPost, "/oauth2/device_authorization", strings.NewReader(payload), apitest.WithHeader("Content-Type", contentType))
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.NoError(t, json.NewDecoder(resp.Body).Decode(&device))
	require.NoError(t, resp.Body.Close())

	lowered := strings.ToLower(device.UserCode)
	spaced := strings.ReplaceAll(lowered, "-", " ")
	resp = client.RequestJSON(t, http.MethodGet, "/v1/oauth/device-requests/"+url.PathEscape(spaced), nil, &struct{}{})
	require.Equal(t, http.StatusOK, resp.StatusCode)

	resp = client.RequestJSON(t, http.MethodGet, "/v1/oauth/device-requests/BCDF-GHJK", nil, &sharedapi.ErrorModel{})
	require.Equal(t, http.StatusNotFound, resp.StatusCode)
}

func TestOAuthMetadataDocumentClient(t *testing.T) {
	t.Parallel()

	server := apitest.NewServer(t)
	client := server.NewAuthenticatedClient(t, "alex@example.com", "Alex Rivera")

	var documentURL string
	documentServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		documentURL = "http://" + r.Host + "/client.json"
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("Cache-Control", "max-age=600")
		_ = json.NewEncoder(w).Encode(map[string]any{
			"client_id":                  documentURL,
			"client_name":                "Cursor",
			"redirect_uris":              []string{testRedirectURI},
			"token_endpoint_auth_method": "none",
		})
	}))
	t.Cleanup(documentServer.Close)

	resp := server.RequestRaw(t, noRedirectClient(), http.MethodGet, authorizeURL(documentServer.URL+"/client.json", testRedirectURI, "state-9"), nil)
	require.Equal(t, http.StatusFound, resp.StatusCode)
	require.NoError(t, resp.Body.Close())

	requestID := requestIDFrom(t, resp.Header.Get("Location"))
	var view struct {
		Client struct {
			ID           string  `json:"id"`
			Name         string  `json:"name"`
			Kind         string  `json:"kind"`
			VerifiedHost *string `json:"verified_host"`
		} `json:"client"`
	}
	resp = client.RequestJSON(t, http.MethodGet, "/v1/oauth/authorization-requests/"+requestID, nil, &view)
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.Equal(t, documentURL, view.Client.ID)
	require.Equal(t, "Cursor", view.Client.Name)
	require.Equal(t, "metadata_document", view.Client.Kind)
	require.Equal(t, documentURL, "http://"+strings.TrimPrefix(documentURL, "http://"))
	require.NotNil(t, view.Client.VerifiedHost)

	var decided decisionResponse
	resp = client.RequestJSON(t, http.MethodPost, "/v1/oauth/authorization-requests/"+requestID+"/decision", map[string]bool{"approve": true}, &decided)
	require.Equal(t, http.StatusOK, resp.StatusCode)

	code := codeFromRedirect(t, decided.RedirectTo)
	resp2, tokens, failure := tokenRequest(t, server, url.Values{
		"grant_type":    {"authorization_code"},
		"code":          {code},
		"client_id":     {documentURL},
		"redirect_uri":  {testRedirectURI},
		"code_verifier": {testVerifier},
	})
	require.Equal(t, http.StatusOK, resp2.StatusCode, "token error %q: %s", failure.Error, failure.Description)
	require.NotEmpty(t, tokens.AccessToken)
}

func TestOAuthConnectionsListAndDisconnect(t *testing.T) {
	t.Parallel()

	server := apitest.NewServer(t)
	client := server.NewAuthenticatedClient(t, "alex@example.com", "Alex Rivera")
	_, tokens := connectAgent(t, server, client, testRedirectURI)

	var connections []struct {
		ID     string `json:"id"`
		Client struct {
			Name string `json:"name"`
		} `json:"client"`
		Scopes []string `json:"scopes"`
	}
	var body []struct {
		ID     string `json:"id"`
		Client struct {
			Name string `json:"name"`
		} `json:"client"`
		Scopes []string `json:"scopes"`
	}
	resp := client.RequestJSON(t, http.MethodGet, "/v1/oauth/connections", nil, &body)
	require.Equal(t, http.StatusOK, resp.StatusCode)
	connections = body
	require.Len(t, connections, 1)
	require.Equal(t, testClientName, connections[0].Client.Name)
	require.Equal(t, []string{"api.read", "api.write"}, connections[0].Scopes)

	resp = client.RequestJSON(t, http.MethodDelete, "/v1/oauth/connections/"+connections[0].ID, nil, nil)
	require.Equal(t, http.StatusNoContent, resp.StatusCode)

	resp = server.RequestJSON(t, nil, http.MethodGet, "/v1/me", nil, &sharedapi.ErrorModel{}, apitest.WithHeader("Authorization", "Bearer "+tokens.AccessToken))
	require.Equal(t, http.StatusUnauthorized, resp.StatusCode)

	resp = client.RequestJSON(t, http.MethodGet, "/v1/oauth/connections", nil, &body)
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.Empty(t, body)
}

func TestOAuthRevokeEndsTheGrant(t *testing.T) {
	t.Parallel()

	server := apitest.NewServer(t)
	client := server.NewAuthenticatedClient(t, "alex@example.com", "Alex Rivera")
	registered, tokens := connectAgent(t, server, client, testRedirectURI)

	contentType, payload := form(url.Values{"token": {tokens.AccessToken}, "client_id": {registered.ClientID}})
	resp := server.RequestRaw(t, nil, http.MethodPost, "/oauth2/revoke", strings.NewReader(payload), apitest.WithHeader("Content-Type", contentType))
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.NoError(t, resp.Body.Close())

	resp = server.RequestJSON(t, nil, http.MethodGet, "/v1/me", nil, &sharedapi.ErrorModel{}, apitest.WithHeader("Authorization", "Bearer "+tokens.AccessToken))
	require.Equal(t, http.StatusUnauthorized, resp.StatusCode)

	// Revocation is idempotent.
	resp = server.RequestRaw(t, nil, http.MethodPost, "/oauth2/revoke", strings.NewReader(payload), apitest.WithHeader("Content-Type", contentType))
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.NoError(t, resp.Body.Close())
}

func TestOAuthSessionOnlyRoutesRefuseAnAgentToken(t *testing.T) {
	t.Parallel()

	server := apitest.NewServer(t)
	client := server.NewAuthenticatedClient(t, "alex@example.com", "Alex Rivera")
	agentToken := client.NewAgentToken(t)

	tests := []struct {
		method string
		path   string
		body   any
	}{
		{method: http.MethodGet, path: "/v1/oauth/connections"},
		{method: http.MethodGet, path: "/v1/oauth/authorization-requests/019d37b7-0001-7aaa-8aaa-000000000001"},
		{method: http.MethodPost, path: "/v1/oauth/authorization-requests/019d37b7-0001-7aaa-8aaa-000000000001/decision", body: map[string]bool{"approve": true}},
		{method: http.MethodGet, path: "/v1/oauth/device-requests/BCDF-GHJK"},
		{method: http.MethodPost, path: "/v1/oauth/device-requests/BCDF-GHJK/decision", body: map[string]bool{"approve": true}},
	}

	for _, test := range tests {
		t.Run(test.method+" "+test.path, func(t *testing.T) {
			t.Parallel()

			var problem sharedapi.ErrorModel
			resp := server.RequestJSON(t, nil, test.method, test.path, test.body, &problem, apitest.WithHeader("Authorization", "Bearer "+agentToken))
			require.Equal(t, http.StatusForbidden, resp.StatusCode)
			require.Empty(t, cmp.Diff(sharedapi.ErrorModel{
				Status: http.StatusForbidden,
				Title:  "Forbidden",
				Detail: "this needs a browser session, not an agent token",
				Key:    sharedapi.ErrorKeySessionRequired,
			}, problem))
		})
	}
}

func TestOAuthScopesLimitWhatATokenMayDo(t *testing.T) {
	t.Parallel()

	server := apitest.NewServer(t)
	client := server.NewAuthenticatedClient(t, "alex@example.com", "Alex Rivera")

	t.Run("read only token cannot write", func(t *testing.T) {
		t.Parallel()

		readOnly := client.NewAgentToken(t, domainoauth.ScopeRead)
		var problem sharedapi.ErrorModel
		resp := server.RequestJSON(t, nil, http.MethodPost, "/v1/groups", map[string]any{"name": "Lisbon", "kind": "trip"}, &problem, apitest.WithHeader("Authorization", "Bearer "+readOnly))
		require.Equal(t, http.StatusForbidden, resp.StatusCode)
		require.Equal(t, sharedapi.ErrorKeyInsufficientScope, problem.Key)
		require.Equal(t, `Bearer error="insufficient_scope", scope="api.write"`, resp.Header.Get("WWW-Authenticate"))

		resp = server.RequestJSON(t, nil, http.MethodGet, "/v1/me", nil, &struct{}{}, apitest.WithHeader("Authorization", "Bearer "+readOnly))
		require.Equal(t, http.StatusOK, resp.StatusCode)
	})

	t.Run("write only token cannot read", func(t *testing.T) {
		t.Parallel()

		writeOnly := client.NewAgentToken(t, domainoauth.ScopeWrite)
		var problem sharedapi.ErrorModel
		resp := server.RequestJSON(t, nil, http.MethodGet, "/v1/me", nil, &problem, apitest.WithHeader("Authorization", "Bearer "+writeOnly))
		require.Equal(t, http.StatusForbidden, resp.StatusCode)
		require.Equal(t, sharedapi.ErrorKeyInsufficientScope, problem.Key)
		require.Equal(t, `Bearer error="insufficient_scope", scope="api.read"`, resp.Header.Get("WWW-Authenticate"))
	})
}

func TestOAuthDiscoveryDocuments(t *testing.T) {
	t.Parallel()

	server := apitest.NewServer(t)

	var protected struct {
		Resource             string   `json:"resource"`
		ResourceName         string   `json:"resource_name"`
		AuthorizationServers []string `json:"authorization_servers"`
		ScopesSupported      []string `json:"scopes_supported"`
	}
	resp := server.RequestJSON(t, nil, http.MethodGet, "/.well-known/oauth-protected-resource", nil, &protected)
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.Equal(t, server.URL(), protected.Resource)
	require.Equal(t, "ChipIn", protected.ResourceName)
	require.Empty(t, cmp.Diff([]string{server.URL()}, protected.AuthorizationServers))
	require.Empty(t, cmp.Diff([]string{"api.read", "api.write"}, protected.ScopesSupported))

	resp = server.RequestJSON(t, nil, http.MethodGet, "/.well-known/oauth-protected-resource/mcp", nil, &protected)
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.Equal(t, server.URL()+"/mcp", protected.Resource)

	var authorizationServer struct {
		Issuer                            string   `json:"issuer"`
		AuthorizationEndpoint             string   `json:"authorization_endpoint"`
		TokenEndpoint                     string   `json:"token_endpoint"`
		RegistrationEndpoint              string   `json:"registration_endpoint"`
		DeviceAuthorizationEndpoint       string   `json:"device_authorization_endpoint"`
		RevocationEndpoint                string   `json:"revocation_endpoint"`
		CodeChallengeMethodsSupported     []string `json:"code_challenge_methods_supported"`
		ClientIDMetadataDocumentSupported bool     `json:"client_id_metadata_document_supported"`
		GrantTypesSupported               []string `json:"grant_types_supported"`
	}
	resp = server.RequestJSON(t, nil, http.MethodGet, "/.well-known/oauth-authorization-server", nil, &authorizationServer)
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.Equal(t, server.URL(), authorizationServer.Issuer)
	require.Equal(t, server.URL()+"/oauth2/authorize", authorizationServer.AuthorizationEndpoint)
	require.Equal(t, server.URL()+"/oauth2/token", authorizationServer.TokenEndpoint)
	require.Equal(t, server.URL()+"/oauth2/register", authorizationServer.RegistrationEndpoint)
	require.Equal(t, server.URL()+"/oauth2/device_authorization", authorizationServer.DeviceAuthorizationEndpoint)
	require.Equal(t, server.URL()+"/oauth2/revoke", authorizationServer.RevocationEndpoint)
	require.Empty(t, cmp.Diff([]string{"S256"}, authorizationServer.CodeChallengeMethodsSupported))
	require.True(t, authorizationServer.ClientIDMetadataDocumentSupported)
	require.Contains(t, authorizationServer.GrantTypesSupported, domainoauth.GrantTypeDeviceCode)

	resp = server.RequestRaw(t, nil, http.MethodGet, "/auth.md", nil)
	require.Equal(t, http.StatusOK, resp.StatusCode)
	rawSkill, err := io.ReadAll(resp.Body)
	require.NoError(t, err)
	require.NoError(t, resp.Body.Close())
	skill := string(rawSkill)
	require.Contains(t, resp.Header.Get("Content-Type"), "text/markdown")
	require.Contains(t, skill, server.URL()+"/oauth2/register")
	require.NotContains(t, skill, "X-API-Key")
}

func TestOAuthRegistrationRefusesBadMetadata(t *testing.T) {
	t.Parallel()

	server := apitest.NewServer(t)

	tests := []struct {
		name string
		body map[string]any
		want string
	}{
		{
			name: "secret auth method",
			body: map[string]any{"client_name": "Bad", "redirect_uris": []string{testRedirectURI}, "token_endpoint_auth_method": "client_secret_basic"},
			want: "invalid_client_metadata",
		},
		{
			name: "javascript redirect",
			body: map[string]any{"client_name": "Bad", "redirect_uris": []string{"javascript:alert(1)"}},
			want: "invalid_redirect_uri",
		},
		{
			name: "code grant without a redirect",
			body: map[string]any{"client_name": "Bad"},
			want: "invalid_redirect_uri",
		},
		{
			name: "missing name",
			body: map[string]any{"redirect_uris": []string{testRedirectURI}},
			want: "invalid_client_metadata",
		},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			t.Parallel()

			var failure oauthError
			resp := server.RequestJSON(t, nil, http.MethodPost, "/oauth2/register", test.body, &failure)
			require.Equal(t, http.StatusBadRequest, resp.StatusCode)
			require.Equal(t, test.want, failure.Error)
		})
	}
}
