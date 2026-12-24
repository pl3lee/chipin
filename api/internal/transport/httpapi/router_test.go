package httpapi

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/google/go-cmp/cmp"
	"github.com/google/uuid"
	"github.com/pl3lee/chipin/api/internal/config"
	domainoauth "github.com/pl3lee/chipin/api/internal/domain/oauth"
	domainsession "github.com/pl3lee/chipin/api/internal/domain/session"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	authservice "github.com/pl3lee/chipin/api/internal/service/auth"
	sharedapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/shared"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"
)

func TestNewUsesPublicAppOriginForSchemaURLs(t *testing.T) {
	t.Parallel()

	userID := uuid.MustParse("0195df03-b401-7000-8000-000000009001")
	authSvc := sharedapi.NewAuthServiceMock(t)
	authSvc.EXPECT().Authenticate(mock.Anything, authservice.AuthenticateInput{SessionToken: "unit-token"}).Return(authservice.AuthenticateOutput{
		User:    domainuser.User{ID: userID},
		Session: domainsession.Session{ID: uuid.MustParse("0195df03-b401-7000-8000-000000009002"), UserID: userID},
	}, nil)
	authSvc.EXPECT().UpdateMe(mock.Anything, authservice.UpdateMeInput{UserID: userID}).Return(authservice.UpdateMeOutput{}, errInternal)

	handler := New(config.Config{
		PublicAppOrigin: "https://chipin.example.test",
	}, Dependencies{AuthService: authSvc})

	req := httptest.NewRequest(http.MethodPatch, "/v1/me", strings.NewReader("{}"))
	req.Host = "api:8080"
	req.Header.Set("Authorization", "Bearer unit-token")
	rec := httptest.NewRecorder()

	handler.ServeHTTP(rec, req)

	require.Equal(t, http.StatusInternalServerError, rec.Code)
	var body map[string]any
	require.NoError(t, json.NewDecoder(rec.Body).Decode(&body))
	require.Empty(t, cmp.Diff(map[string]any{
		"$schema": "https://chipin.example.test/schemas/ErrorModel.json",
		"title":   "Internal Server Error",
		"status":  float64(http.StatusInternalServerError),
		"detail":  "Internal Server Error",
		"key":     "internal_error",
	}, body))

	req = httptest.NewRequest(http.MethodGet, "/openapi.json", nil)
	req.Host = "api:8080"
	rec = httptest.NewRecorder()

	handler.ServeHTTP(rec, req)

	require.Equal(t, http.StatusOK, rec.Code)
	var openapiBody struct {
		Info struct {
			Title   string `json:"title"`
			Version string `json:"version"`
		} `json:"info"`
		Servers []struct {
			URL string `json:"url"`
		} `json:"servers"`
	}
	require.NoError(t, json.NewDecoder(rec.Body).Decode(&openapiBody))
	require.Empty(t, cmp.Diff(struct {
		Title   string `json:"title"`
		Version string `json:"version"`
	}{Title: "ChipIn API", Version: "0.1.0"}, openapiBody.Info))
	require.Empty(t, cmp.Diff([]struct {
		URL string `json:"url"`
	}{{URL: "https://chipin.example.test"}}, openapiBody.Servers))
}

func TestEveryUnauthenticatedRequestCarriesTheResourceMetadataChallenge(t *testing.T) {
	t.Parallel()

	authSvc := sharedapi.NewAuthServiceMock(t)
	authSvc.EXPECT().Authenticate(mock.Anything, mock.Anything).
		Return(authservice.AuthenticateOutput{}, domainoauth.ErrInvalidToken)

	handler := New(config.Config{PublicAppOrigin: "https://chipin.example.test"}, Dependencies{AuthService: authSvc})

	const restChallenge = `Bearer resource_metadata="https://chipin.example.test/.well-known/oauth-protected-resource"`
	const mcpChallenge = `Bearer resource_metadata="https://chipin.example.test/.well-known/oauth-protected-resource/mcp"`

	tests := []struct {
		name      string
		method    string
		path      string
		token     string
		body      string
		challenge string
	}{
		{name: "an invalid access token on /v1/me", method: http.MethodGet, path: "/v1/me", token: "cia_bogus", challenge: restChallenge},
		{name: "an invalid access token on /v1/groups", method: http.MethodGet, path: "/v1/groups", token: "cia_bogus", challenge: restChallenge},
		{name: "an invalid session token on /v1/me", method: http.MethodGet, path: "/v1/me", token: "bogus", challenge: restChallenge},
		{name: "an invalid session token on /v1/auth/logout", method: http.MethodPost, path: "/v1/auth/logout", token: "bogus", challenge: restChallenge},
		{name: "an invalid access token on /mcp", method: http.MethodPost, path: "/mcp", token: "cia_bogus", body: `{"jsonrpc":"2.0","id":1,"method":"tools/list"}`, challenge: mcpChallenge},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			t.Parallel()

			req := httptest.NewRequest(test.method, test.path, strings.NewReader(test.body))
			req.Header.Set("Authorization", "Bearer "+test.token)
			req.Header.Set("Content-Type", "application/json")
			req.Header.Set("Accept", "application/json, text/event-stream")
			rec := httptest.NewRecorder()

			handler.ServeHTTP(rec, req)

			require.Equal(t, http.StatusUnauthorized, rec.Code, rec.Body.String())
			require.Equal(t, test.challenge, rec.Header().Get("WWW-Authenticate"))
		})
	}
}

func TestOpenAPIDocumentsProfilePhotoContract(t *testing.T) {
	t.Parallel()

	handler := New(config.Config{}, Dependencies{AuthService: sharedapi.NewAuthServiceMock(t)})
	req := httptest.NewRequest(http.MethodGet, "/openapi.json", nil)
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)

	require.Equal(t, http.StatusOK, rec.Code)
	var spec struct {
		Paths map[string]json.RawMessage `json:"paths"`
	}
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &spec))

	var putPath struct {
		Put struct {
			RequestBody struct {
				Required bool `json:"required"`
				Content  map[string]struct {
					Schema struct {
						Required   []string                     `json:"required"`
						Properties map[string]map[string]string `json:"properties"`
					} `json:"schema"`
				} `json:"content"`
			}
			Responses map[string]struct {
				Content map[string]struct {
					Schema map[string]string `json:"schema"`
				} `json:"content"`
			} `json:"responses"`
		} `json:"put"`
	}
	require.NoError(t, json.Unmarshal(spec.Paths["/v1/me/avatar"], &putPath))
	put := putPath.Put
	require.True(t, put.RequestBody.Required)
	multipartMedia, ok := put.RequestBody.Content["multipart/form-data"]
	require.True(t, ok)
	require.Contains(t, multipartMedia.Schema.Required, "file")
	fileSchema, ok := multipartMedia.Schema.Properties["file"]
	require.True(t, ok)
	require.Equal(t, "string", fileSchema["type"])
	require.Equal(t, "binary", fileSchema["format"])
	_, ok = put.Responses["422"]
	require.True(t, ok, "PUT avatar documents validation failures")

	var getPath struct {
		Get struct {
			Responses map[string]struct {
				Content map[string]struct {
					Schema map[string]string `json:"schema"`
				} `json:"content"`
			} `json:"responses"`
		} `json:"get"`
	}
	require.NoError(t, json.Unmarshal(spec.Paths["/v1/avatars/{id}"], &getPath))
	content := getPath.Get.Responses["200"].Content
	for _, mediaType := range []string{"image/jpeg", "image/png"} {
		media, ok := content[mediaType]
		require.True(t, ok, mediaType)
		require.Equal(t, "string", media.Schema["type"])
		require.Equal(t, "binary", media.Schema["format"])
	}
}
