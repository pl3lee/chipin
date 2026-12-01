//go:build integration
// +build integration

package me_test

import (
	"net/http"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"
	"github.com/google/go-cmp/cmp/cmpopts"
	apikeyapi "github.com/pl3lee/chipin/api/internal/api/api_key"
	"github.com/pl3lee/chipin/api/internal/api/apitest"
	groupsapi "github.com/pl3lee/chipin/api/internal/api/groups"
	meapi "github.com/pl3lee/chipin/api/internal/api/me"
	persontransport "github.com/pl3lee/chipin/api/internal/api/persontransport"
	sharedapi "github.com/pl3lee/chipin/api/internal/api/shared"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	"github.com/stretchr/testify/require"
)

// A person who signs up after this feature has no onboarded_at, so every client
// shows the first-run flow until the person finishes or skips it.
func TestOnboardingRoutes_Integration_ANewPersonSeesTheFlow(t *testing.T) {
	t.Parallel()

	server := apitest.NewServer(t)
	client := server.NewAuthenticatedClient(t, "new@example.com", "New Person", apitest.WithNeedsOnboarding())
	email := "new@example.com"

	var before meapi.MeResponseBody
	resp := client.RequestJSON(t, http.MethodGet, "/v1/me", nil, &before)
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.Empty(t, cmp.Diff(meapi.MeResponseBody{
		ID:              client.UserID,
		Name:            "New Person",
		Email:           &email,
		AvatarURL:       "",
		IsPlaceholder:   false,
		IsDeleted:       false,
		DefaultCurrency: domainuser.DefaultCurrency,
		NeedsOnboarding: true,
	}, before))

	resp = client.RequestJSON(t, http.MethodPost, "/v1/me/onboarding/complete", nil, nil)
	require.Equal(t, http.StatusNoContent, resp.StatusCode)

	var after meapi.MeResponseBody
	resp = client.RequestJSON(t, http.MethodGet, "/v1/me", nil, &after)
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.Empty(t, cmp.Diff(meapi.MeResponseBody{
		ID:              client.UserID,
		Name:            "New Person",
		Email:           &email,
		AvatarURL:       "",
		IsPlaceholder:   false,
		IsDeleted:       false,
		DefaultCurrency: domainuser.DefaultCurrency,
		NeedsOnboarding: false,
	}, after))
}

// Finishing twice keeps the first timestamp: a client that retries a failed
// answer does not move the date it reports.
func TestOnboardingRoutes_Integration_CompletingTwiceKeepsTheFirstTimestamp(t *testing.T) {
	t.Parallel()

	server := apitest.NewServer(t)
	client := server.NewAuthenticatedClient(t, "twice@example.com", "Twice Person", apitest.WithNeedsOnboarding())

	resp := client.RequestJSON(t, http.MethodPost, "/v1/me/onboarding/complete", nil, nil)
	require.Equal(t, http.StatusNoContent, resp.StatusCode)
	first := onboardedAt(t, server, client.UserID)
	require.False(t, first.IsZero())

	// A second call an hour later must not move the stored timestamp.
	time.Sleep(10 * time.Millisecond)
	resp = client.RequestJSON(t, http.MethodPost, "/v1/me/onboarding/complete", nil, nil)
	require.Equal(t, http.StatusNoContent, resp.StatusCode)
	require.Equal(t, first, onboardedAt(t, server, client.UserID))
}

// A placeholder was added by someone else, so the claim is the first time the
// person sees ChipIn: the flow shows on the row the claim keeps.
func TestOnboardingRoutes_Integration_AClaimedPlaceholderSeesTheFlow(t *testing.T) {
	t.Parallel()

	server := apitest.NewServer(t)
	owner := server.NewAuthenticatedClient(t, "owner@example.com", "Owner Person")

	var placeholder persontransport.Person
	resp := owner.RequestJSON(t, http.MethodPost, "/v1/friends", map[string]string{
		"name":  "Grandma",
		"email": "grandma@example.com",
	}, &placeholder)
	require.Equal(t, http.StatusOK, resp.StatusCode)
	grandma := "grandma@example.com"
	require.Empty(t, cmp.Diff(persontransport.Person{
		Name:          "Grandma",
		Email:         &grandma,
		AvatarURL:     "",
		IsPlaceholder: true,
		IsDeleted:     false,
	}, placeholder, cmpopts.IgnoreFields(persontransport.Person{}, "ID")))

	claimed := server.NewAuthenticatedClient(t, "grandma@example.com", "Grandma", apitest.WithNeedsOnboarding())
	require.Equal(t, placeholder.ID, claimed.UserID, "the sign-in claims the placeholder instead of making a person")
	require.Nil(t, rawOnboardedAt(t, server, claimed.UserID), "the claim keeps the placeholder's empty onboarded_at")

	var me meapi.MeResponseBody
	resp = claimed.RequestJSON(t, http.MethodGet, "/v1/me", nil, &me)
	require.Equal(t, http.StatusOK, resp.StatusCode)
	email := "grandma@example.com"
	require.Empty(t, cmp.Diff(meapi.MeResponseBody{
		ID:              placeholder.ID,
		Name:            "Grandma",
		Email:           &email,
		AvatarURL:       "",
		IsPlaceholder:   false,
		IsDeleted:       false,
		DefaultCurrency: domainuser.DefaultCurrency,
		NeedsOnboarding: true,
	}, me))
}

// The endpoint takes the same credentials as PATCH /v1/me: a person driving the
// app through an API key finishes the flow the same way.
func TestOnboardingRoutes_Integration_CompletingWorksWithAnAPIKey(t *testing.T) {
	t.Parallel()

	server := apitest.NewServer(t)
	client := server.NewAuthenticatedClient(t, "key@example.com", "Key Person", apitest.WithNeedsOnboarding())

	var created apikeyapi.CreateAPIKeyResponseBody
	resp := client.RequestJSON(t, http.MethodPost, "/v1/auth/api-keys", map[string]string{"name": "laptop"}, &created)
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.Empty(t, cmp.Diff(apikeyapi.CreateAPIKeyResponseBody{
		Name: "laptop",
	}, created, cmpopts.IgnoreFields(apikeyapi.CreateAPIKeyResponseBody{}, "APIKey", "CreatedAt", "ID", "LastUsedAt", "Prefix")))

	resp = server.RequestJSON(t, nil, http.MethodPost, "/v1/me/onboarding/complete", nil, nil, apitest.WithHeader("X-API-Key", created.APIKey))
	require.Equal(t, http.StatusNoContent, resp.StatusCode)

	email := "key@example.com"
	var me meapi.MeResponseBody
	resp = client.RequestJSON(t, http.MethodGet, "/v1/me", nil, &me)
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.Empty(t, cmp.Diff(meapi.MeResponseBody{
		ID:              client.UserID,
		Name:            "Key Person",
		Email:           &email,
		AvatarURL:       "",
		IsPlaceholder:   false,
		IsDeleted:       false,
		DefaultCurrency: domainuser.DefaultCurrency,
		NeedsOnboarding: false,
	}, me))
}

// The server never refuses a call because the flow is unfinished: each person
// adds a group before they have completed anything.
func TestOnboardingRoutes_Integration_NothingWaitsForTheFlow(t *testing.T) {
	t.Parallel()

	server := apitest.NewServer(t)
	client := server.NewAuthenticatedClient(t, "early@example.com", "Early Person", apitest.WithNeedsOnboarding())

	var group groupsapi.GroupBody
	resp := client.RequestJSON(t, http.MethodPost, "/v1/groups", map[string]any{
		"name":             "First flat",
		"kind":             "home",
		"default_currency": "USD",
		"members":          []map[string]string{},
	}, &group)
	require.Equal(t, http.StatusOK, resp.StatusCode)
	email := "early@example.com"
	require.Empty(t, cmp.Diff(groupsapi.GroupBody{
		Name:            "First flat",
		Kind:            "home",
		DefaultCurrency: "USD",
		SimplifyDebts:   true,
		Members: []groupsapi.GroupMemberBody{{
			Person: persontransport.Person{Name: "Early Person", Email: &email},
		}},
	}, group,
		cmpopts.IgnoreFields(groupsapi.GroupBody{}, "ID", "CreatedAt", "InviteURL"),
		cmpopts.IgnoreFields(groupsapi.GroupMemberBody{}, "DefaultWeight"),
		cmpopts.IgnoreFields(persontransport.Person{}, "ID")))
}

func TestOnboardingRoutes_Integration_RequiresCredentials(t *testing.T) {
	t.Parallel()

	server := apitest.NewServer(t)

	var body sharedapi.ErrorModel
	resp := server.RequestJSON(t, nil, http.MethodPost, "/v1/me/onboarding/complete", nil, &body)
	require.Equal(t, http.StatusUnauthorized, resp.StatusCode)
	require.Empty(t, cmp.Diff(sharedapi.ErrorModel{
		Status: http.StatusUnauthorized,
		Title:  "Unauthorized",
		Detail: "missing credentials",
		Key:    sharedapi.ErrorKeyMissingCredentials,
	}, body))
}

func onboardedAt(t *testing.T, server *apitest.Server, userID string) time.Time {
	t.Helper()

	value := rawOnboardedAt(t, server, userID)
	require.NotNil(t, value)

	return *value
}

func rawOnboardedAt(t *testing.T, server *apitest.Server, userID string) *time.Time {
	t.Helper()

	var value *time.Time
	require.NoError(t, server.Pool().QueryRow(t.Context(),
		"SELECT onboarded_at FROM users WHERE id = $1::uuid", userID,
	).Scan(&value))

	return value
}
