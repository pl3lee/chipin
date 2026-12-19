//go:build integration
// +build integration

package me_test

import (
	"net/http"
	"testing"

	"github.com/google/go-cmp/cmp"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	"github.com/pl3lee/chipin/api/internal/transport/httpapi/apitest"
	meapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/me"
	"github.com/stretchr/testify/require"
)

func TestMeRoutes_Integration_Me(t *testing.T) {
	t.Parallel()

	server := apitest.NewServer(t)
	client := server.NewAuthenticatedClient(t, "me@example.com", "Me User")
	email := "me@example.com"

	var body meapi.MeResponseBody
	resp := client.RequestJSON(t, http.MethodGet, "/v1/me", nil, &body)
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.Empty(t, cmp.Diff(meapi.MeResponseBody{
		ID:              client.UserID,
		Name:            "Me User",
		Email:           &email,
		AvatarURL:       "",
		IsPlaceholder:   false,
		DefaultCurrency: domainuser.DefaultCurrency,
	}, body))
}

func TestMeRoutes_Integration_UpdateMe(t *testing.T) {
	t.Parallel()

	server := apitest.NewServer(t)
	client := server.NewAuthenticatedClient(t, "profile@example.com", "Before Name")
	email := "profile@example.com"
	expected := meapi.MeResponseBody{
		ID:              client.UserID,
		Name:            "After Name",
		Email:           &email,
		AvatarURL:       "",
		IsPlaceholder:   false,
		DefaultCurrency: "EUR",
	}

	var body meapi.MeResponseBody
	resp := client.RequestJSON(t, http.MethodPatch, "/v1/me", map[string]string{
		"name":             "After Name",
		"default_currency": "eUr",
	}, &body)
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.Empty(t, cmp.Diff(expected, body))

	var fetched meapi.MeResponseBody
	resp = client.RequestJSON(t, http.MethodGet, "/v1/me", nil, &fetched)
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.Empty(t, cmp.Diff(expected, fetched))
}

func TestMeRoutes_Integration_RequiresAuth(t *testing.T) {
	t.Parallel()

	server := apitest.NewServer(t)

	apitest.AssertStatus(t, server.RequestJSON(t, nil, http.MethodGet, "/v1/me", nil, nil), http.StatusUnauthorized)
	apitest.AssertStatus(t, server.RequestJSON(t, nil, http.MethodGet, "/v1/me", nil, nil, apitest.WithHeader("Authorization", "Bearer invalid-session")), http.StatusUnauthorized)
}
