package oauth

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/url"
	"strings"

	"github.com/go-chi/chi/v5"
	sharedapi "github.com/pl3lee/chipin/api/internal/api/shared"
	domainoauth "github.com/pl3lee/chipin/api/internal/domain/oauth"
	oauthservice "github.com/pl3lee/chipin/api/internal/service/oauth"
)

// maxRequestBodyBytes bounds a registration body; a metadata document is capped
// smaller still by the fetcher.
const maxRequestBodyBytes = 16 << 10

// RawService is the authorization server as the agent-facing endpoints use it.
type RawService interface {
	RegisterClient(ctx context.Context, input oauthservice.RegisterClientInput) (oauthservice.RegisterClientOutput, error)
	StartAuthorization(ctx context.Context, input oauthservice.StartAuthorizationInput) (oauthservice.StartAuthorizationOutput, error)
	ExchangeAuthorizationCode(ctx context.Context, input oauthservice.ExchangeAuthorizationCodeInput) (oauthservice.TokenOutput, error)
	Refresh(ctx context.Context, input oauthservice.RefreshInput) (oauthservice.TokenOutput, error)
	StartDeviceAuthorization(ctx context.Context, input oauthservice.StartDeviceAuthorizationInput) (oauthservice.StartDeviceAuthorizationOutput, error)
	ExchangeDeviceCode(ctx context.Context, input oauthservice.ExchangeDeviceCodeInput) (oauthservice.TokenOutput, error)
	Revoke(ctx context.Context, tokenValue string) error
}

// AgentHandler serves the endpoints a client calls by itself, outside Huma
// because they answer form-encoded requests and the OAuth error shape.
type AgentHandler struct {
	service      RawService
	publicOrigin string
	scopes       []string
}

func NewAgentHandler(service RawService, publicOrigin string, scopes []string) AgentHandler {
	return AgentHandler{
		service:      service,
		publicOrigin: strings.TrimRight(strings.TrimSpace(publicOrigin), "/"),
		scopes:       scopes,
	}
}

func RegisterRawRoutes(router chi.Router, handler AgentHandler) {
	router.Post("/oauth2/register", handler.register)
	router.Get("/oauth2/authorize", handler.authorize)
	router.Post("/oauth2/token", handler.token)
	router.Post("/oauth2/device_authorization", handler.deviceAuthorization)
	router.Post("/oauth2/revoke", handler.revoke)
	router.Get("/auth.md", handler.skill)
	registerDiscoveryRoutes(router, handler)
}

type registerRequestBody struct {
	ClientName              string   `json:"client_name"`
	RedirectURIs            []string `json:"redirect_uris"`
	GrantTypes              []string `json:"grant_types"`
	TokenEndpointAuthMethod string   `json:"token_endpoint_auth_method"`
	ClientURI               string   `json:"client_uri"`
	LogoURI                 string   `json:"logo_uri"`
	SoftwareID              string   `json:"software_id"`
	SoftwareVersion         string   `json:"software_version"`
}

type registerResponseBody struct {
	ClientID                string   `json:"client_id"`
	ClientIDIssuedAt        int64    `json:"client_id_issued_at"`
	ClientName              string   `json:"client_name"`
	RedirectURIs            []string `json:"redirect_uris"`
	GrantTypes              []string `json:"grant_types"`
	TokenEndpointAuthMethod string   `json:"token_endpoint_auth_method"`
	ClientURI               *string  `json:"client_uri,omitempty"`
	LogoURI                 *string  `json:"logo_uri,omitempty"`
	SoftwareID              *string  `json:"software_id,omitempty"`
	SoftwareVersion         *string  `json:"software_version,omitempty"`
}

type tokenResponseBody struct {
	AccessToken  string `json:"access_token"`
	TokenType    string `json:"token_type"`
	ExpiresIn    int    `json:"expires_in"`
	RefreshToken string `json:"refresh_token"`
	Scope        string `json:"scope"`
}

type deviceAuthorizationResponseBody struct {
	DeviceCode              string `json:"device_code"`
	UserCode                string `json:"user_code"`
	VerificationURI         string `json:"verification_uri"`
	VerificationURIComplete string `json:"verification_uri_complete"`
	ExpiresIn               int    `json:"expires_in"`
	Interval                int    `json:"interval"`
}

func (h AgentHandler) register(w http.ResponseWriter, r *http.Request) {
	var body registerRequestBody
	if !decodeJSON(w, r, &body) {
		return
	}

	result, err := h.service.RegisterClient(r.Context(), oauthservice.RegisterClientInput{
		Name:                    body.ClientName,
		RedirectURIs:            body.RedirectURIs,
		GrantTypes:              body.GrantTypes,
		TokenEndpointAuthMethod: body.TokenEndpointAuthMethod,
		ClientURI:               body.ClientURI,
		LogoURI:                 body.LogoURI,
		SoftwareID:              body.SoftwareID,
		SoftwareVersion:         body.SoftwareVersion,
	})
	if err != nil {
		writeRegisterError(w, r, err)
		return
	}

	client := result.Client
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusCreated, registerResponseBody{
		ClientID:                client.ID,
		ClientIDIssuedAt:        client.IssuedAt.Unix(),
		ClientName:              client.Name,
		RedirectURIs:            client.RedirectURIs,
		GrantTypes:              client.GrantTypes,
		TokenEndpointAuthMethod: "none",
		ClientURI:               client.URI,
		LogoURI:                 client.LogoURI,
		SoftwareID:              client.SoftwareID,
		SoftwareVersion:         client.SoftwareVersion,
	})
}

// authorize validates the request and sends the browser to the web consent page,
// or back to the client with an error once its redirect URI is trusted.
func (h AgentHandler) authorize(w http.ResponseWriter, r *http.Request) {
	query := r.URL.Query()
	result, err := h.service.StartAuthorization(r.Context(), oauthservice.StartAuthorizationInput{
		ResponseType:        query.Get("response_type"),
		ClientID:            query.Get("client_id"),
		RedirectURI:         query.Get("redirect_uri"),
		CodeChallenge:       query.Get("code_challenge"),
		CodeChallengeMethod: query.Get("code_challenge_method"),
		Scope:               query.Get("scope"),
		State:               query.Get("state"),
		Resource:            query.Get("resource"),
	})
	if err != nil {
		if !errors.Is(err, domainoauth.ErrClientNotFound) &&
			!errors.Is(err, domainoauth.ErrInvalidClientID) &&
			!errors.Is(err, domainoauth.ErrRedirectURIMismatch) &&
			!errors.Is(err, domainoauth.ErrInvalidRedirectURI) &&
			!errors.Is(err, domainoauth.ErrUnsupportedResponseType) &&
			!errors.Is(err, domainoauth.ErrUnsupportedGrantType) &&
			!errors.Is(err, domainoauth.ErrInvalidScope) &&
			!errors.Is(err, domainoauth.ErrInvalidTarget) &&
			!errors.Is(err, domainoauth.ErrInvalidCodeChallenge) {
			sharedapi.LogInternalError(r.Context(), err)
			writeOAuthError(w, http.StatusInternalServerError, errorCodeServerError, "internal error")
			return
		}

		code := authorizeErrorCode(err)
		if result.RedirectURI == "" {
			http.Redirect(w, r, h.webURL("/authorize?"+url.Values{"error": {code}}.Encode()), http.StatusFound)
			return
		}

		redirectTo := result.RedirectURI
		if parsed, parseErr := url.Parse(redirectTo); parseErr == nil {
			values := parsed.Query()
			values.Set("error", code)
			if result.State != "" {
				values.Set("state", result.State)
			}
			parsed.RawQuery = values.Encode()
			redirectTo = parsed.String()
		}
		http.Redirect(w, r, redirectTo, http.StatusFound)
		return
	}

	http.Redirect(w, r, h.webURL("/authorize?"+url.Values{"request": {result.Request.ID.String()}}.Encode()), http.StatusFound)
}

func (h AgentHandler) token(w http.ResponseWriter, r *http.Request) {
	// RFC 6749 section 5.1: a response that carries credentials must not be
	// stored by clients or intermediaries.
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Pragma", "no-cache")

	if err := r.ParseForm(); err != nil {
		writeOAuthError(w, http.StatusBadRequest, errorCodeInvalidRequest, "request body must be form-encoded")
		return
	}

	grantType := strings.TrimSpace(r.PostForm.Get("grant_type"))
	switch grantType {
	case domainoauth.GrantTypeAuthorizationCode:
		h.exchangeCode(w, r)
	case domainoauth.GrantTypeRefreshToken:
		h.refresh(w, r)
	case domainoauth.GrantTypeDeviceCode:
		h.exchangeDeviceCode(w, r)
	default:
		writeOAuthError(w, http.StatusBadRequest, errorCodeUnsupportedGrantType,
			"grant_type must be authorization_code, refresh_token or "+domainoauth.GrantTypeDeviceCode)
	}
}

func (h AgentHandler) exchangeCode(w http.ResponseWriter, r *http.Request) {
	code := strings.TrimSpace(r.PostForm.Get("code"))
	clientID := strings.TrimSpace(r.PostForm.Get("client_id"))
	redirectURI := strings.TrimSpace(r.PostForm.Get("redirect_uri"))
	verifier := strings.TrimSpace(r.PostForm.Get("code_verifier"))
	if code == "" || clientID == "" || redirectURI == "" || verifier == "" {
		writeOAuthError(w, http.StatusBadRequest, errorCodeInvalidRequest,
			"code, client_id, redirect_uri and code_verifier are required")
		return
	}

	tokens, err := h.service.ExchangeAuthorizationCode(r.Context(), oauthservice.ExchangeAuthorizationCodeInput{
		Code:         code,
		ClientID:     clientID,
		RedirectURI:  redirectURI,
		CodeVerifier: verifier,
	})
	if err != nil {
		writeTokenError(w, r, err)
		return
	}

	writeTokens(w, tokens)
}

func (h AgentHandler) refresh(w http.ResponseWriter, r *http.Request) {
	refreshToken := strings.TrimSpace(r.PostForm.Get("refresh_token"))
	clientID := strings.TrimSpace(r.PostForm.Get("client_id"))
	if refreshToken == "" || clientID == "" {
		writeOAuthError(w, http.StatusBadRequest, errorCodeInvalidRequest, "refresh_token and client_id are required")
		return
	}

	tokens, err := h.service.Refresh(r.Context(), oauthservice.RefreshInput{
		RefreshToken: refreshToken,
		ClientID:     clientID,
		Scope:        r.PostForm.Get("scope"),
	})
	if err != nil {
		writeTokenError(w, r, err)
		return
	}

	writeTokens(w, tokens)
}

func (h AgentHandler) exchangeDeviceCode(w http.ResponseWriter, r *http.Request) {
	deviceCode := strings.TrimSpace(r.PostForm.Get("device_code"))
	clientID := strings.TrimSpace(r.PostForm.Get("client_id"))
	if deviceCode == "" || clientID == "" {
		writeOAuthError(w, http.StatusBadRequest, errorCodeInvalidRequest, "device_code and client_id are required")
		return
	}

	tokens, err := h.service.ExchangeDeviceCode(r.Context(), oauthservice.ExchangeDeviceCodeInput{
		DeviceCode: deviceCode,
		ClientID:   clientID,
	})
	if err != nil {
		writeTokenError(w, r, err)
		return
	}

	writeTokens(w, tokens)
}

func (h AgentHandler) deviceAuthorization(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")

	if err := r.ParseForm(); err != nil {
		writeOAuthError(w, http.StatusBadRequest, errorCodeInvalidRequest, "request body must be form-encoded")
		return
	}

	clientID := strings.TrimSpace(r.PostForm.Get("client_id"))
	if clientID == "" {
		writeOAuthError(w, http.StatusBadRequest, errorCodeInvalidRequest, "client_id is required")
		return
	}

	result, err := h.service.StartDeviceAuthorization(r.Context(), oauthservice.StartDeviceAuthorizationInput{
		ClientID: clientID,
		Scope:    r.PostForm.Get("scope"),
		Resource: r.PostForm.Get("resource"),
	})
	if err != nil {
		writeTokenError(w, r, err)
		return
	}

	writeJSON(w, http.StatusOK, deviceAuthorizationResponseBody{
		DeviceCode:              result.DeviceCode,
		UserCode:                result.UserCode,
		VerificationURI:         result.VerificationURI,
		VerificationURIComplete: result.VerificationURIComplete,
		ExpiresIn:               result.ExpiresIn,
		Interval:                result.Interval,
	})
}

func (h AgentHandler) revoke(w http.ResponseWriter, r *http.Request) {
	if err := r.ParseForm(); err != nil {
		writeOAuthError(w, http.StatusBadRequest, errorCodeInvalidRequest, "request body must be form-encoded")
		return
	}

	tokenValue := strings.TrimSpace(r.PostForm.Get("token"))
	if tokenValue == "" {
		writeOAuthError(w, http.StatusBadRequest, errorCodeInvalidRequest, "token is required")
		return
	}

	if err := h.service.Revoke(r.Context(), tokenValue); err != nil {
		sharedapi.LogInternalError(r.Context(), err)
		writeOAuthError(w, http.StatusInternalServerError, errorCodeServerError, "internal error")
		return
	}

	// RFC 7009: revocation is idempotent and answers 200 even for an unknown token.
	w.WriteHeader(http.StatusOK)
}

func writeTokens(w http.ResponseWriter, tokens oauthservice.TokenOutput) {
	writeJSON(w, http.StatusOK, tokenResponseBody{
		AccessToken:  tokens.AccessToken,
		TokenType:    "Bearer",
		ExpiresIn:    tokens.ExpiresIn,
		RefreshToken: tokens.RefreshToken,
		Scope:        tokens.Scopes.String(),
	})
}

// origin is the public base URL clients use: the configured public origin, or
// the request's own origin when nothing is configured (local development).
func (h AgentHandler) origin(r *http.Request) string {
	if h.publicOrigin != "" {
		return h.publicOrigin
	}

	return requestOrigin(r)
}

// webURL is a page on the web app's origin, which is the same public origin.
// Without one configured the page is reached relatively on the request's host.
func (h AgentHandler) webURL(path string) string {
	if h.publicOrigin != "" {
		return h.publicOrigin + path
	}

	return path
}

func requestOrigin(r *http.Request) string {
	scheme := "https"
	switch {
	case r.Header.Get("X-Forwarded-Proto") != "":
		forwarded, _, _ := strings.Cut(r.Header.Get("X-Forwarded-Proto"), ",")
		scheme = strings.TrimSpace(forwarded)
	case r.TLS == nil:
		scheme = "http"
	}

	host := strings.TrimSpace(r.Host)
	if host == "" {
		return ""
	}

	return scheme + "://" + host
}

func decodeJSON(w http.ResponseWriter, r *http.Request, target any) bool {
	r.Body = http.MaxBytesReader(w, r.Body, maxRequestBodyBytes)

	if err := json.NewDecoder(r.Body).Decode(target); err != nil {
		var maxBytesError *http.MaxBytesError
		if errors.As(err, &maxBytesError) {
			writeOAuthError(w, http.StatusRequestEntityTooLarge, errorCodeInvalidRequest, "request body is too large")
			return false
		}

		writeOAuthError(w, http.StatusBadRequest, errorCodeInvalidRequest, "request body must be a JSON object")
		return false
	}

	return true
}
