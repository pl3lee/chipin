// Package oauth serves the agent-authorization endpoints: the Huma routes a
// signed-in client uses to approve a request, and the raw OAuth 2.1 endpoints a
// client calls by itself.
package oauth

import (
	"context"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"github.com/google/uuid"
	domainoauth "github.com/pl3lee/chipin/api/internal/domain/oauth"
	oauthservice "github.com/pl3lee/chipin/api/internal/service/oauth"
	sharedapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/shared"
)

// Service is the authorization server the handlers call.
type Service interface {
	RawService
	GetAuthorizationRequest(ctx context.Context, requestID uuid.UUID) (oauthservice.AuthorizationRequestView, error)
	DecideAuthorization(ctx context.Context, input oauthservice.DecideAuthorizationInput) (oauthservice.DecideAuthorizationOutput, error)
	GetDeviceRequest(ctx context.Context, userCode string) (oauthservice.DeviceRequestView, error)
	DecideDevice(ctx context.Context, input oauthservice.DecideDeviceInput) error
	ListConnections(ctx context.Context, userID uuid.UUID) ([]oauthservice.Connection, error)
	Disconnect(ctx context.Context, userID uuid.UUID, grantID uuid.UUID) error
}

type Handler struct {
	authService sharedapi.AuthService
	service     Service
}

// OAuthClientBody is the client as a consent screen or the connections list
// shows it. ChipIn never verifies who wrote a client, so the screen shows the
// host it came from as unverified.
type OAuthClientBody struct {
	ID           string  `json:"id"`
	Name         string  `json:"name"`
	URI          *string `json:"uri"`
	LogoURI      *string `json:"logo_uri"`
	Kind         string  `json:"kind"`
	VerifiedHost *string `json:"verified_host"`
}

type AuthorizationRequestResponseBody struct {
	Client    OAuthClientBody `json:"client"`
	Scopes    []string        `json:"scopes"`
	ExpiresAt string          `json:"expires_at"`
}

type GetAuthorizationRequestInput struct {
	Authorization string `header:"Authorization"`
	RequestID     string `path:"requestId" apicheck:"required,uuid_not_nil"`
}

type GetAuthorizationRequestOutput struct {
	Body AuthorizationRequestResponseBody
}

type DecideAuthorizationRequestBody struct {
	Approve bool `json:"approve"`
}

type DecideAuthorizationInput struct {
	Authorization string `header:"Authorization"`
	RequestID     string `path:"requestId" apicheck:"required,uuid_not_nil"`
	Body          DecideAuthorizationRequestBody
}

type DecideAuthorizationResponseBody struct {
	RedirectTo string `json:"redirect_to"`
}

type DecideAuthorizationOutput struct {
	Body DecideAuthorizationResponseBody
}

type DeviceRequestResponseBody struct {
	UserCode  string          `json:"user_code"`
	Client    OAuthClientBody `json:"client"`
	Scopes    []string        `json:"scopes"`
	ExpiresAt string          `json:"expires_at"`
}

type GetDeviceRequestInput struct {
	Authorization string `header:"Authorization"`
	UserCode      string `path:"userCode" apicheck:"required"`
}

type GetDeviceRequestOutput struct {
	Body DeviceRequestResponseBody
}

type DecideDeviceRequestBody struct {
	Approve bool `json:"approve"`
}

type DecideDeviceInput struct {
	Authorization string `header:"Authorization"`
	UserCode      string `path:"userCode" apicheck:"required"`
	Body          DecideDeviceRequestBody
}

type DecideDeviceOutput struct{}

type ConnectionResponseBody struct {
	ID         string          `json:"id"`
	Client     OAuthClientBody `json:"client"`
	Scopes     []string        `json:"scopes"`
	CreatedAt  string          `json:"created_at"`
	LastUsedAt *string         `json:"last_used_at"`
}

type ListConnectionsInput struct {
	Authorization string `header:"Authorization"`
}

type ListConnectionsOutput struct {
	Body []ConnectionResponseBody
}

type DeleteConnectionInput struct {
	Authorization string `header:"Authorization"`
	ConnectionID  string `path:"connectionId" apicheck:"required,uuid_not_nil"`
}

type DeleteConnectionOutput struct{}

func RegisterRoutes(api huma.API, authService sharedapi.AuthService, service Service) {
	h := Handler{authService: authService, service: service}

	clientExample := map[string]any{
		"id":            "cic_4f8a2c1b9e7d6350a1b2c3d4e5f60718",
		"name":          "Claude Code",
		"uri":           "https://claude.ai",
		"logo_uri":      nil,
		"kind":          "registered",
		"verified_host": "claude.ai",
	}

	huma.Get(api, "/v1/oauth/authorization-requests/{requestId}", h.getAuthorizationRequest, sharedapi.WithOpenAPIExample(sharedapi.OpenAPIExample{
		Parameters: map[string]any{"requestId": sharedapi.ExampleUserID},
		Response: map[string]any{
			"client":     clientExample,
			"scopes":     []any{"api.read", "api.write"},
			"expires_at": "2026-05-22T17:31:25Z",
		},
	}))
	huma.Post(api, "/v1/oauth/authorization-requests/{requestId}/decision", h.decideAuthorization, sharedapi.WithOpenAPIExample(sharedapi.OpenAPIExample{
		Parameters: map[string]any{"requestId": sharedapi.ExampleUserID},
		Request:    map[string]any{"approve": true},
		Response: map[string]any{
			"redirect_to": "https://claude.ai/callback?code=example&state=xyz",
		},
	}))
	huma.Get(api, "/v1/oauth/device-requests/{userCode}", h.getDeviceRequest, sharedapi.WithOpenAPIExample(sharedapi.OpenAPIExample{
		Parameters: map[string]any{"userCode": "BCDF-GHJK"},
		Response: map[string]any{
			"user_code":  "BCDF-GHJK",
			"client":     clientExample,
			"scopes":     []any{"api.read", "api.write"},
			"expires_at": "2026-05-22T17:31:25Z",
		},
	}))
	decideDeviceOperation := huma.Operation{
		Method:        "POST",
		Path:          "/v1/oauth/device-requests/{userCode}/decision",
		DefaultStatus: 204,
	}
	sharedapi.WithOpenAPIExample(sharedapi.OpenAPIExample{
		Parameters: map[string]any{"userCode": "BCDF-GHJK"},
		Request:    map[string]any{"approve": true},
	})(&decideDeviceOperation)
	huma.Register(api, decideDeviceOperation, h.decideDevice)

	connection := map[string]any{
		"id":           sharedapi.ExampleUserID,
		"client":       clientExample,
		"scopes":       []any{"api.read", "api.write"},
		"created_at":   "2026-03-30T10:00:00Z",
		"last_used_at": "2026-03-30T11:00:00Z",
	}
	huma.Get(api, "/v1/oauth/connections", h.listConnections, sharedapi.WithOpenAPIExample(sharedapi.OpenAPIExample{
		Response: []any{connection},
	}))
	deleteConnectionOperation := huma.Operation{
		Method:        "DELETE",
		Path:          "/v1/oauth/connections/{connectionId}",
		DefaultStatus: 204,
	}
	sharedapi.WithOpenAPIExample(sharedapi.OpenAPIExample{
		Parameters: map[string]any{"connectionId": sharedapi.ExampleUserID},
	})(&deleteConnectionOperation)
	huma.Register(api, deleteConnectionOperation, h.deleteConnection)
}

func (h Handler) getAuthorizationRequest(ctx context.Context, input *GetAuthorizationRequestInput) (*GetAuthorizationRequestOutput, error) {
	authenticated, err := sharedapi.AuthenticateSession(ctx, h.authService, input.Authorization)
	if err != nil {
		return nil, err
	}
	requestID, err := uuid.Parse(input.RequestID)
	if err != nil {
		return nil, sharedapi.NotFound(sharedapi.ErrorKeyAuthorizationRequestNotFound, "authorization request not found")
	}

	view, viewErr := h.service.GetAuthorizationRequest(ctx, requestID)
	if viewErr != nil {
		return nil, authorizationRequestError(ctx, viewErr)
	}
	_ = authenticated

	return &GetAuthorizationRequestOutput{Body: AuthorizationRequestResponseBody{
		Client:    newOAuthClientBody(view.Client),
		Scopes:    view.Request.Scopes.List(),
		ExpiresAt: formatTimestamp(view.Request.ExpiresAt),
	}}, nil
}

func (h Handler) decideAuthorization(ctx context.Context, input *DecideAuthorizationInput) (*DecideAuthorizationOutput, error) {
	authenticated, err := sharedapi.AuthenticateSession(ctx, h.authService, input.Authorization)
	if err != nil {
		return nil, err
	}
	if err := sharedapi.ValidateStruct(input); err != nil {
		return nil, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, err.Error())
	}
	requestID, err := uuid.Parse(input.RequestID)
	if err != nil {
		return nil, sharedapi.NotFound(sharedapi.ErrorKeyAuthorizationRequestNotFound, "authorization request not found")
	}

	decided, decideErr := h.service.DecideAuthorization(ctx, oauthservice.DecideAuthorizationInput{
		RequestID: requestID,
		UserID:    authenticated.User.ID,
		Approve:   input.Body.Approve,
	})
	if decideErr != nil {
		return nil, authorizationRequestError(ctx, decideErr)
	}

	return &DecideAuthorizationOutput{Body: DecideAuthorizationResponseBody{RedirectTo: decided.RedirectTo}}, nil
}

func (h Handler) getDeviceRequest(ctx context.Context, input *GetDeviceRequestInput) (*GetDeviceRequestOutput, error) {
	if _, err := sharedapi.AuthenticateSession(ctx, h.authService, input.Authorization); err != nil {
		return nil, err
	}

	view, viewErr := h.service.GetDeviceRequest(ctx, input.UserCode)
	if viewErr != nil {
		return nil, deviceRequestError(ctx, viewErr)
	}

	return &GetDeviceRequestOutput{Body: DeviceRequestResponseBody{
		UserCode:  domainoauth.DisplayUserCode(view.Device.UserCode),
		Client:    newOAuthClientBody(view.Client),
		Scopes:    view.Device.Scopes.List(),
		ExpiresAt: formatTimestamp(view.Device.ExpiresAt),
	}}, nil
}

func (h Handler) decideDevice(ctx context.Context, input *DecideDeviceInput) (*DecideDeviceOutput, error) {
	authenticated, err := sharedapi.AuthenticateSession(ctx, h.authService, input.Authorization)
	if err != nil {
		return nil, err
	}

	if decideErr := h.service.DecideDevice(ctx, oauthservice.DecideDeviceInput{
		UserCode: input.UserCode,
		UserID:   authenticated.User.ID,
		Approve:  input.Body.Approve,
	}); decideErr != nil {
		return nil, deviceRequestError(ctx, decideErr)
	}

	return &DecideDeviceOutput{}, nil
}

func (h Handler) listConnections(ctx context.Context, input *ListConnectionsInput) (*ListConnectionsOutput, error) {
	authenticated, err := sharedapi.AuthenticateSession(ctx, h.authService, input.Authorization)
	if err != nil {
		return nil, err
	}

	connections, listErr := h.service.ListConnections(ctx, authenticated.User.ID)
	if listErr != nil {
		return nil, sharedapi.InternalError(ctx, listErr)
	}

	out := &ListConnectionsOutput{Body: make([]ConnectionResponseBody, 0, len(connections))}
	for _, connection := range connections {
		out.Body = append(out.Body, ConnectionResponseBody{
			ID:         connection.Grant.ID.String(),
			Client:     newOAuthClientBody(connection.Client),
			Scopes:     connection.Grant.Scopes.List(),
			CreatedAt:  formatTimestamp(connection.Grant.CreatedAt),
			LastUsedAt: formatOptionalTimestamp(connection.Grant.LastUsedAt),
		})
	}

	return out, nil
}

func (h Handler) deleteConnection(ctx context.Context, input *DeleteConnectionInput) (*DeleteConnectionOutput, error) {
	authenticated, err := sharedapi.AuthenticateSession(ctx, h.authService, input.Authorization)
	if err != nil {
		return nil, err
	}
	connectionID, err := uuid.Parse(input.ConnectionID)
	if err != nil {
		return nil, sharedapi.NotFound(sharedapi.ErrorKeyNotFound, "connection not found")
	}

	if disconnectErr := h.service.Disconnect(ctx, authenticated.User.ID, connectionID); disconnectErr != nil {
		return nil, disconnectError(ctx, disconnectErr)
	}

	return &DeleteConnectionOutput{}, nil
}

func newOAuthClientBody(client domainoauth.Client) OAuthClientBody {
	body := OAuthClientBody{
		ID:      client.ID,
		Name:    client.Name,
		URI:     client.URI,
		LogoURI: client.LogoURI,
		Kind:    string(client.Kind),
	}
	if host := client.Host(); host != "" {
		body.VerifiedHost = &host
	}

	return body
}

func formatTimestamp(value time.Time) string {
	return value.UTC().Format(time.RFC3339)
}

func formatOptionalTimestamp(value *time.Time) *string {
	if value == nil {
		return nil
	}

	formatted := formatTimestamp(*value)
	return &formatted
}
