package auth

import (
	"context"
	"testing"

	"github.com/google/uuid"
	domainidentity "github.com/pl3lee/chipin/api/internal/domain/identity"
	domainsession "github.com/pl3lee/chipin/api/internal/domain/session"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"
)

func TestLoginWithEmailResolvesIdentity(t *testing.T) {
	codes := new(EmailSignInCodesMock)
	identities := new(SignInIdentityRepositoryMock)
	sessions := new(SessionRepositoryMock)
	personID := uuid.MustParse("0195df03-b401-7000-8000-000000000001")
	identities.EXPECT().ResolveSignIn(mock.Anything, mock.MatchedBy(func(input domainidentity.ResolveInput) bool {
		return input.Identity.Provider == domainidentity.ProviderEmail && input.Identity.EmailVerified && input.Identity.EmailAuthoritative && input.NewUser.Name == "ada"
	})).Return(domainidentity.Resolved{User: domainuser.User{ID: personID, HasIdentity: true}}, nil)
	sessions.EXPECT().CreateSession(mock.Anything, mock.Anything).RunAndReturn(func(_ context.Context, input domainsession.Session) (domainsession.Session, error) { return input, nil })
	codes.EXPECT().Check(mock.Anything, "ada@example.com", "123456").Return("ada@example.com", nil)
	service := NewAuthService(nil, nil, sessions, nil, identities, nil, domainuser.SignupPolicy{}, 0, nil, codes, nil)
	_, err := service.LoginWithEmail(context.Background(), LoginWithEmailInput{Email: "ada@example.com", Code: "123456"})
	require.NoError(t, err)
}
