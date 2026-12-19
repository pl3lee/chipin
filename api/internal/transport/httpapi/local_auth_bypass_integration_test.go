//go:build integration
// +build integration

package httpapi_test

import (
	"net/http"
	"strings"
	"testing"

	"github.com/google/go-cmp/cmp"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	authservice "github.com/pl3lee/chipin/api/internal/service/auth"
	"github.com/pl3lee/chipin/api/internal/transport/httpapi/apitest"
	meapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/me"
	"github.com/stretchr/testify/require"
)

func TestLocalAuthBypass_Integration(t *testing.T) {
	t.Parallel()

	server := apitest.NewServer(t, apitest.WithLocalAuthBypass())

	var me meapi.MeResponseBody
	resp := server.RequestJSON(t, nil, http.MethodGet, "/v1/me", nil, &me)
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.NotEmpty(t, me.ID)
	devEmail := authservice.LocalBypassEmail
	require.Empty(t, cmp.Diff(meapi.MeResponseBody{
		ID:              me.ID,
		Name:            authservice.LocalBypassName,
		Email:           &devEmail,
		AvatarURL:       "",
		IsPlaceholder:   false,
		DefaultCurrency: domainuser.DefaultCurrency,
	}, me))
	bearerToken := resp.Header.Get("Authorization")
	require.True(t, strings.HasPrefix(bearerToken, "Bearer "))
	require.NotEmpty(t, strings.TrimPrefix(bearerToken, "Bearer "))

	var updated meapi.MeResponseBody
	resp = server.RequestJSON(t, nil, http.MethodPatch, "/v1/me", map[string]string{"name": "Dev User Renamed"}, &updated, apitest.WithHeader("Authorization", bearerToken))
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.Equal(t, "Dev User Renamed", updated.Name)
}
