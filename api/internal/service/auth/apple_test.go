package auth

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"
	"github.com/google/uuid"
	domainappleidentity "github.com/pl3lee/chipin/api/internal/domain/appleidentity"
	domainsession "github.com/pl3lee/chipin/api/internal/domain/session"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"
)

func TestAuthServiceImpl_LoginWithApple(t *testing.T) {
	t.Parallel()

	personID := uuid.MustParse("0195df03-b401-7000-8000-00000000a001")

	tests := []struct {
		name       string
		input      LoginWithAppleInput
		signupMode domainuser.SignupMode
		// existingMember is an account whose email Apple verified for this
		// sign-in but that has not signed in with Apple before.
		existingMember bool
		wantLink       bool
		wantName       string
		wantPrivate    bool
		wantErr        error
	}{
		{
			name:    "missing subject",
			input:   LoginWithAppleInput{Email: "person@example.com", EmailVerified: true},
			wantErr: domainappleidentity.ErrInvalidAppleSubject,
		},
		{
			name:    "invalid email",
			input:   LoginWithAppleInput{AppleSubject: "apple-subject", Email: "not-an-email"},
			wantErr: domainuser.ErrInvalidEmail,
		},
		{
			name: "verified address links an existing person",
			input: LoginWithAppleInput{
				AppleSubject: "apple-subject", Email: "Person@Example.com", EmailVerified: true, Name: "Ada Lovelace",
			},
			wantLink: true,
			wantName: "Ada Lovelace",
		},
		{
			name: "unverified address never links",
			input: LoginWithAppleInput{
				AppleSubject: "apple-subject", Email: "person@example.com", Name: "Ada Lovelace",
			},
			wantName: "Ada Lovelace",
		},
		{
			name: "relay address never links",
			input: LoginWithAppleInput{
				AppleSubject: "apple-subject", Email: "abc123@privaterelay.appleid.com", EmailVerified: true,
			},
			wantName:    "abc123",
			wantPrivate: true,
		},
		{
			name: "name hidden by Apple falls back to the email local part",
			input: LoginWithAppleInput{
				AppleSubject: "apple-subject", Email: "ada@example.com", EmailVerified: true,
			},
			wantLink: true,
			wantName: "ada",
		},
		{
			name:     "no name and no address falls back to a neutral name",
			input:    LoginWithAppleInput{AppleSubject: "apple-subject"},
			wantName: "ChipIn user",
		},
		{
			name:       "invite-only server refuses a stranger",
			input:      LoginWithAppleInput{AppleSubject: "apple-subject", Email: "stranger@example.com", EmailVerified: true},
			signupMode: domainuser.SignupModeInvited,
			wantErr:    domainuser.ErrSignupClosed,
		},
		{
			name: "invite-only server lets an existing member add Apple",
			input: LoginWithAppleInput{
				AppleSubject: "apple-subject", Email: "member@example.com", EmailVerified: true,
			},
			signupMode:     domainuser.SignupModeInvited,
			existingMember: true,
			wantLink:       true,
			wantName:       "member",
		},
		{
			name: "invite-only server refuses an existing member's email Apple did not verify",
			input: LoginWithAppleInput{
				AppleSubject: "apple-subject", Email: "member@example.com",
			},
			signupMode:     domainuser.SignupModeInvited,
			existingMember: true,
			wantErr:        domainuser.ErrSignupClosed,
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			now := time.Date(2026, 11, 29, 12, 0, 0, 0, time.UTC)
			appleRepository := NewAppleIdentityRepositoryMock(t)
			sessionRepository := NewSessionRepositoryMock(t)
			inviteRepository := NewInviteRepositoryMock(t)
			userRepository := NewUserRepositoryMock(t)

			service := NewAuthService(
				userRepository,
				NewAPIKeyRepositoryMock(t),
				sessionRepository,
				inviteRepository,
				appleRepository,
				nil,
				domainuser.SignupPolicy{Mode: tt.signupMode},
				time.Hour,
			)
			service.now = func() time.Time { return now }

			if tt.signupMode == domainuser.SignupModeInvited {
				appleRepository.EXPECT().GetUserByAppleSubject(mock.Anything, domainappleidentity.Identity{Subject: "apple-subject"}).Return(domainuser.User{}, domainuser.ErrUserNotFound)
				knownEmail := domainuser.User{}
				knownEmailErr := domainuser.ErrUserNotFound
				if tt.existingMember {
					knownEmail = domainuser.User{
						ID:            personID,
						Email:         "member@example.com",
						GoogleSubject: "google-subject",
						Name:          "Member",
					}
					knownEmailErr = nil
				}
				userRepository.EXPECT().GetUserByEmail(mock.Anything, mock.Anything).Return(knownEmail, knownEmailErr)
			}

			if tt.wantErr == nil {
				appleRepository.EXPECT().ResolveAppleAccount(mock.Anything, mock.MatchedBy(func(input domainappleidentity.ResolveInput) bool {
					return input.LinkByEmail == tt.wantLink &&
						input.Identity.NormalizedSubject() == "apple-subject" &&
						input.Identity.IsPrivateEmail == tt.wantPrivate &&
						input.NewUser.Name == tt.wantName
				})).Return(domainappleidentity.Resolved{
					Identity: domainappleidentity.Identity{ID: uuid.MustParse("0195df03-b401-7000-8000-00000000a002")},
					User:     domainuser.User{ID: personID, Email: "person@example.com", Name: tt.wantName},
				}, nil)
				sessionRepository.EXPECT().CreateSession(mock.Anything, mock.Anything).RunAndReturn(func(_ context.Context, input domainsession.Session) (domainsession.Session, error) {
					return input, nil
				})
			}

			output, err := service.LoginWithApple(t.Context(), tt.input)
			if tt.wantErr != nil {
				require.ErrorIs(t, err, tt.wantErr)
				return
			}

			require.NoError(t, err)
			require.Equal(t, personID, output.User.ID)
			require.NotEmpty(t, output.SessionToken)
			require.Empty(t, cmp.Diff(personID, output.Session.UserID))
		})
	}
}

func TestAuthServiceImpl_RevokeAppleIdentities(t *testing.T) {
	t.Parallel()

	userID := uuid.MustParse("0195df03-b401-7000-8000-00000000a003")

	t.Run("revokes every stored refresh token", func(t *testing.T) {
		t.Parallel()

		appleRepository := NewAppleIdentityRepositoryMock(t)
		appleRepository.EXPECT().ListAppleIdentitiesByUser(mock.Anything, domainappleidentity.Identity{UserID: userID}).Return([]domainappleidentity.Identity{
			{ID: uuid.MustParse("0195df03-b401-7000-8000-00000000a004"), ClientID: "app.chipin.web", RefreshToken: "web-refresh-token"},
			{ID: uuid.MustParse("0195df03-b401-7000-8000-00000000a005"), ClientID: "app.chipin.mobile", RefreshToken: ""},
		}, nil)
		revoker := &appleTokenRevokerStub{}
		service := newAppleRevokeService(t, appleRepository, revoker)

		require.NoError(t, service.RevokeAppleIdentities(t.Context(), RevokeAppleIdentitiesInput{UserID: userID}))
		require.Equal(t, []string{"app.chipin.web:web-refresh-token"}, revoker.revoked)
	})

	t.Run("an Apple failure does not stop the deletion", func(t *testing.T) {
		t.Parallel()

		appleRepository := NewAppleIdentityRepositoryMock(t)
		appleRepository.EXPECT().ListAppleIdentitiesByUser(mock.Anything, mock.Anything).Return([]domainappleidentity.Identity{
			{ID: uuid.MustParse("0195df03-b401-7000-8000-00000000a006"), ClientID: "app.chipin.web", RefreshToken: "web-refresh-token"},
		}, nil)
		revoker := &appleTokenRevokerStub{err: errors.New("apple is down")}
		service := newAppleRevokeService(t, appleRepository, revoker)

		require.NoError(t, service.RevokeAppleIdentities(t.Context(), RevokeAppleIdentitiesInput{UserID: userID}))
		require.Len(t, revoker.revoked, 1)
	})

	t.Run("a storage failure is reported", func(t *testing.T) {
		t.Parallel()

		appleRepository := NewAppleIdentityRepositoryMock(t)
		appleRepository.EXPECT().ListAppleIdentitiesByUser(mock.Anything, mock.Anything).Return(nil, errors.New("database unavailable"))
		service := newAppleRevokeService(t, appleRepository, &appleTokenRevokerStub{})

		require.ErrorContains(t, service.RevokeAppleIdentities(t.Context(), RevokeAppleIdentitiesInput{UserID: userID}), "list apple identities")
	})

	t.Run("a server without Apple identities revokes nothing", func(t *testing.T) {
		t.Parallel()

		service := NewAuthService(
			NewUserRepositoryMock(t),
			NewAPIKeyRepositoryMock(t),
			NewSessionRepositoryMock(t),
			NewInviteRepositoryMock(t),
			nil,
			nil,
			domainuser.SignupPolicy{},
			time.Hour,
		)

		require.NoError(t, service.RevokeAppleIdentities(t.Context(), RevokeAppleIdentitiesInput{UserID: userID}))
	})
}

type appleTokenRevokerStub struct {
	err     error
	revoked []string
}

func (s *appleTokenRevokerStub) RevokeRefreshToken(_ context.Context, clientID string, refreshToken string) error {
	s.revoked = append(s.revoked, clientID+":"+refreshToken)
	return s.err
}

func newAppleRevokeService(t *testing.T, appleRepository AppleIdentityRepository, revoker AppleTokenRevoker) *AuthServiceImpl {
	t.Helper()

	return NewAuthService(
		NewUserRepositoryMock(t),
		NewAPIKeyRepositoryMock(t),
		NewSessionRepositoryMock(t),
		NewInviteRepositoryMock(t),
		appleRepository,
		revoker,
		domainuser.SignupPolicy{},
		time.Hour,
	)
}
