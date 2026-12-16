package auth

import (
	"context"
	"errors"
	"testing"

	"github.com/google/uuid"
	domainidentity "github.com/pl3lee/chipin/api/internal/domain/identity"
	domainsession "github.com/pl3lee/chipin/api/internal/domain/session"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	signincode "github.com/pl3lee/chipin/api/internal/service/signincode"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"
)

type emailCodesFake struct {
	address           string
	sendErr, checkErr error
}

func (f *emailCodesFake) Send(_ context.Context, address string) (string, error) {
	f.address = address
	return address, f.sendErr
}
func (f *emailCodesFake) Check(_ context.Context, address, code string) (string, error) {
	f.address = address
	return address, f.checkErr
}

func TestStartEmailSignInDelegatesToCodeService(t *testing.T) {
	codes := &emailCodesFake{}
	service := NewAuthService(nil, nil, nil, nil, nil, nil, domainuser.SignupPolicy{}, 0, nil, codes)
	require.NoError(t, service.StartEmailSignIn(context.Background(), "Person@example.com"))
	require.Equal(t, "Person@example.com", codes.address)
}

func TestStartEmailSignInMapsCodeServiceErrors(t *testing.T) {
	codes := &emailCodesFake{sendErr: signincode.ErrTooManyAttempts}
	service := NewAuthService(nil, nil, nil, nil, nil, nil, domainuser.SignupPolicy{}, 0, nil, codes)
	require.ErrorIs(t, service.StartEmailSignIn(context.Background(), "a@example.com"), ErrEmailTooManyAttempts)
	codes.sendErr = signincode.ErrUnavailable
	require.ErrorIs(t, service.StartEmailSignIn(context.Background(), "a@example.com"), ErrEmailUnavailable)
}

func TestLoginWithEmailResolvesIdentity(t *testing.T) {
	codes := &emailCodesFake{}
	identities := new(SignInIdentityRepositoryMock)
	sessions := new(SessionRepositoryMock)
	personID := uuid.MustParse("0195df03-b401-7000-8000-000000000001")
	identities.EXPECT().ResolveSignIn(mock.Anything, mock.MatchedBy(func(input domainidentity.ResolveInput) bool {
		return input.Identity.Provider == domainidentity.ProviderEmail && input.Identity.EmailVerified && input.Identity.EmailAuthoritative && input.NewUser.Name == "ada"
	})).Return(domainidentity.Resolved{User: domainuser.User{ID: personID, HasIdentity: true}}, nil)
	sessions.EXPECT().CreateSession(mock.Anything, mock.Anything).RunAndReturn(func(_ context.Context, input domainsession.Session) (domainsession.Session, error) { return input, nil })
	service := NewAuthService(nil, nil, sessions, nil, identities, nil, domainuser.SignupPolicy{}, 0, nil, codes)
	_, err := service.LoginWithEmail(context.Background(), LoginWithEmailInput{Email: "ada@example.com", Code: "123456"})
	require.NoError(t, err)
	require.Equal(t, "ada@example.com", codes.address)
}

func TestLoginWithEmailMapsCodeErrors(t *testing.T) {
	codes := &emailCodesFake{checkErr: signincode.ErrInvalidCode}
	service := NewAuthService(nil, nil, nil, nil, nil, nil, domainuser.SignupPolicy{}, 0, nil, codes)
	_, err := service.LoginWithEmail(context.Background(), LoginWithEmailInput{Email: "a@example.com"})
	require.ErrorIs(t, err, ErrEmailInvalidCode)
	codes.checkErr = signincode.ErrExpired
	_, err = service.LoginWithEmail(context.Background(), LoginWithEmailInput{Email: "a@example.com"})
	require.ErrorIs(t, err, ErrEmailCodeExpired)
	codes.checkErr = errors.New("storage")
	_, err = service.LoginWithEmail(context.Background(), LoginWithEmailInput{Email: "a@example.com"})
	require.Error(t, err)
}
