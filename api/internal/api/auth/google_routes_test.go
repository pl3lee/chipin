package auth

import (
	"context"
	"net/http"
	"net/url"
	"testing"

	"github.com/danielgtaylor/huma/v2/humatest"
	"github.com/pl3lee/chipin/api/internal/config"
	"github.com/stretchr/testify/require"
)

type googleSignInProtocolStub struct {
	beginInput     googleSignInStart
	beginTarget    string
	completeInput  googleSignInCallback
	completeTarget string
	connectInput   connectStart
	connectTarget  string
}

func (s *googleSignInProtocolStub) Begin(start googleSignInStart) string {
	s.beginInput = start
	return s.beginTarget
}

func (s *googleSignInProtocolStub) BeginConnect(start connectStart) string {
	s.connectInput = start
	return s.connectTarget
}

func (s *googleSignInProtocolStub) Complete(_ context.Context, callback googleSignInCallback) string {
	s.completeInput = callback
	return s.completeTarget
}

func TestGoogleRoutesDelegateToGoogleSignInProtocol(t *testing.T) {
	t.Parallel()

	protocol := &googleSignInProtocolStub{
		beginTarget:    "https://accounts.example.test/authorize",
		completeTarget: "https://app.example.test/auth/callback?sessionToken=session-token",
	}
	_, api := humatest.New(t)
	registerRoutes(api, Handler{googleSignIn: protocol, config: config.Config{GoogleClientID: "id", GoogleClientSecret: "secret"}})

	startResponse := api.Get("/v1/auth/google/start?web_state=" + url.QueryEscape("return / dashboard") + "&invite=invite-token")
	require.Equal(t, http.StatusFound, startResponse.Code)
	require.Equal(t, protocol.beginTarget, startResponse.Header().Get("Location"))
	require.Equal(t, googleSignInStart{WebState: "return / dashboard", Invite: "invite-token"}, protocol.beginInput)

	callbackResponse := api.Get("/v1/auth/google/callback?state=oauth-state&code=authorization-code&error=access_denied")
	require.Equal(t, http.StatusFound, callbackResponse.Code)
	require.Equal(t, protocol.completeTarget, callbackResponse.Header().Get("Location"))
	require.Equal(t, googleSignInCallback{
		State: "oauth-state", Code: "authorization-code", OAuthError: "access_denied",
	}, protocol.completeInput)
}
