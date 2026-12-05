package api

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/google/go-cmp/cmp"
	"github.com/google/uuid"
	sharedapi "github.com/pl3lee/chipin/api/internal/api/shared"
	"github.com/pl3lee/chipin/api/internal/config"
	domainsession "github.com/pl3lee/chipin/api/internal/domain/session"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	authservice "github.com/pl3lee/chipin/api/internal/service/auth"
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
