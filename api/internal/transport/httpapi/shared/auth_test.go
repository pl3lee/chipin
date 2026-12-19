package shared

import (
	"context"
	"errors"
	"net/http"
	"testing"

	"github.com/google/go-cmp/cmp"
	"github.com/google/uuid"
	domainoauth "github.com/pl3lee/chipin/api/internal/domain/oauth"
	domainsession "github.com/pl3lee/chipin/api/internal/domain/session"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	authservice "github.com/pl3lee/chipin/api/internal/service/auth"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"
)

func TestBearerToken(t *testing.T) {
	t.Parallel()

	t.Run("returns bearer token", func(t *testing.T) {
		t.Parallel()

		assert.Equal(t, "header-token", BearerToken("Bearer header-token"))
	})

	t.Run("returns empty string for non-bearer values", func(t *testing.T) {
		t.Parallel()

		assert.Empty(t, BearerToken("header-token"))
	})
}

func TestMixedCredentials(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name          string
		authorization string
		want          Credentials
		wantErr       error
	}{
		{
			name:          "session token",
			authorization: "Bearer chs_session_token",
			want:          Credentials{SessionToken: "chs_session_token"},
		},
		{
			name:          "access token",
			authorization: "Bearer " + domainoauth.AccessTokenPrefix + "unit-access-token",
			want:          Credentials{AccessToken: domainoauth.AccessTokenPrefix + "unit-access-token"},
		},
		{
			name:    "missing",
			wantErr: ErrMissingCredentials,
		},
		{
			name:          "not a bearer value",
			authorization: "Basic dW5pdDp1bml0",
			wantErr:       ErrMissingCredentials,
		},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			t.Parallel()

			credentials, err := MixedCredentials(test.authorization)
			if test.wantErr != nil {
				require.ErrorIs(t, err, test.wantErr)
				return
			}
			require.NoError(t, err)
			require.Empty(t, cmp.Diff(test.want, credentials))
		})
	}
}

func TestAuthenticateMixed(t *testing.T) {
	t.Parallel()

	ctx := context.Background()
	userID := uuid.MustParse("0195df03-b401-7000-8000-00000000c001")
	grantID := uuid.MustParse("0195df03-b401-7000-8000-00000000c002")
	sessionID := uuid.MustParse("0195df03-b401-7000-8000-00000000c003")
	accessToken := domainoauth.AccessTokenPrefix + "unit-access-token"

	authSvc := NewAuthServiceMock(t)
	authSvc.EXPECT().Authenticate(mock.Anything, authservice.AuthenticateInput{AccessToken: accessToken}).Return(authservice.AuthenticateOutput{
		User:  domainuser.User{ID: userID},
		Grant: domainoauth.Grant{ID: grantID, UserID: userID, Scopes: domainoauth.NewScopeSet(domainoauth.ScopeRead)},
	}, nil)
	authSvc.EXPECT().Authenticate(mock.Anything, authservice.AuthenticateInput{SessionToken: "unit-session"}).Return(authservice.AuthenticateOutput{
		User:    domainuser.User{ID: userID},
		Session: domainsession.Session{ID: sessionID, UserID: userID},
	}, nil)
	authSvc.EXPECT().Authenticate(mock.Anything, authservice.AuthenticateInput{AccessToken: domainoauth.AccessTokenPrefix + "bad"}).Return(authservice.AuthenticateOutput{}, domainoauth.ErrInvalidToken)

	principal, err := AuthenticateMixed(ctx, authSvc, "Bearer "+accessToken)
	require.NoError(t, err)
	require.True(t, principal.ViaAgent())
	require.False(t, principal.SessionOnly())
	require.True(t, principal.HasScope(domainoauth.ScopeRead))
	require.False(t, principal.HasScope(domainoauth.ScopeWrite))
	require.Empty(t, cmp.Diff(domainoauth.Grant{ID: grantID, UserID: userID, Scopes: domainoauth.NewScopeSet(domainoauth.ScopeRead)}, principal.Grant))

	principal, err = AuthenticateMixed(ctx, authSvc, "Bearer unit-session")
	require.NoError(t, err)
	require.False(t, principal.ViaAgent())
	require.True(t, principal.SessionOnly())
	require.True(t, principal.HasScope(domainoauth.ScopeWrite), "a browser session holds every scope")

	_, err = AuthenticateMixed(ctx, authSvc, "")
	require.Error(t, err)
	assert.Contains(t, err.Error(), "missing credentials")

	_, err = AuthenticateMixed(ctx, authSvc, "Bearer "+domainoauth.AccessTokenPrefix+"bad")
	require.Error(t, err)
	assert.Contains(t, err.Error(), "invalid credentials")
}

func TestAuthenticateMixedUsesTheContextPrincipal(t *testing.T) {
	t.Parallel()

	userID := uuid.MustParse("0195df03-b401-7000-8000-00000000c004")
	principal := Principal{User: domainuser.User{ID: userID}, Grant: domainoauth.Grant{ID: uuid.MustParse("0195df03-b401-7000-8000-00000000c005")}}
	authSvc := NewAuthServiceMock(t)

	authenticated, err := AuthenticateMixed(withPrincipal(context.Background(), principal), authSvc, "")
	require.NoError(t, err)
	require.Empty(t, cmp.Diff(principal, authenticated))
}

func TestAuthenticateSessionRefusesAnAgentToken(t *testing.T) {
	t.Parallel()

	userID := uuid.MustParse("0195df03-b401-7000-8000-00000000c006")
	accessToken := domainoauth.AccessTokenPrefix + "unit-access-token"
	authSvc := NewAuthServiceMock(t)
	authSvc.EXPECT().Authenticate(mock.Anything, authservice.AuthenticateInput{AccessToken: accessToken}).Return(authservice.AuthenticateOutput{
		User:  domainuser.User{ID: userID},
		Grant: domainoauth.Grant{ID: uuid.MustParse("0195df03-b401-7000-8000-00000000c007"), UserID: userID, Scopes: domainoauth.AllScopes()},
	}, nil)

	_, err := AuthenticateSession(context.Background(), authSvc, "Bearer "+accessToken)
	require.Error(t, err)
	assert.Contains(t, err.Error(), "needs a browser session")

	var problem *ErrorModel
	ok := errors.As(err, &problem)
	require.True(t, ok)
	require.Equal(t, http.StatusForbidden, problem.GetStatus())
	require.Equal(t, ErrorKeySessionRequired, problem.Key)
}
