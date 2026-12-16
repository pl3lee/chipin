package auth

import (
	"context"
	domainanalytics "github.com/pl3lee/chipin/api/internal/domain/analytics"
	"strings"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"
	"github.com/google/uuid"
	domaingroup "github.com/pl3lee/chipin/api/internal/domain/group"
	domainidentity "github.com/pl3lee/chipin/api/internal/domain/identity"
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
		// existingMember is a person whose stored identity was authoritative for
		// the same address, so an authoritative Apple address links to them.
		existingMember bool
		// existingPlaceholder is a placeholder whose email matches the sign-in.
		existingPlaceholder bool
		// signupAllowedEmails stands in for SIGNUP_ALLOWED_EMAILS.
		signupAllowedEmails domainuser.SignupAllowlist
		// currentInvite is a live group invite the sign-in followed.
		currentInvite bool
		wantName      string
		wantErr       error
	}{
		{
			name:    "missing subject",
			input:   LoginWithAppleInput{Email: "person@example.com", EmailVerified: true},
			wantErr: domainidentity.ErrInvalidSubject,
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
			wantName: "abc123",
		},
		{
			name: "name hidden by Apple falls back to the email local part",
			input: LoginWithAppleInput{
				AppleSubject: "apple-subject", Email: "ada@example.com", EmailVerified: true,
			},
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
		{
			name: "invite-only server admits an unverified address that followed an invite",
			input: LoginWithAppleInput{
				AppleSubject: "apple-subject", Email: "stranger@example.com", InviteToken: "invite-token",
			},
			signupMode:    domainuser.SignupModeInvited,
			currentInvite: true,
			wantName:      "stranger",
		},
		{
			name: "invite-only server refuses an allowlisted address Apple did not verify",
			input: LoginWithAppleInput{
				AppleSubject: "apple-subject", Email: "stranger@example.com",
			},
			signupMode:          domainuser.SignupModeInvited,
			signupAllowedEmails: domainuser.SignupAllowlist{"stranger@example.com"},
			wantErr:             domainuser.ErrSignupClosed,
		},
		{
			name: "invite-only server refuses a placeholder whose email Apple did not verify",
			input: LoginWithAppleInput{
				AppleSubject: "apple-subject", Email: "grandma@example.com",
			},
			signupMode:          domainuser.SignupModeInvited,
			existingPlaceholder: true,
			wantErr:             domainuser.ErrSignupClosed,
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			now := time.Date(2026, 11, 29, 12, 0, 0, 0, time.UTC)
			signInRepository := NewSignInIdentityRepositoryMock(t)
			sessionRepository := NewSessionRepositoryMock(t)
			inviteRepository := NewInviteRepositoryMock(t)
			userRepository := NewUserRepositoryMock(t)

			service := NewAuthService(
				userRepository,
				NewOAuthTokenRepositoryMock(t),
				sessionRepository,
				inviteRepository,
				signInRepository,
				nil,
				domainuser.SignupPolicy{Mode: tt.signupMode, AllowedEmails: tt.signupAllowedEmails},
				time.Hour,
				domainanalytics.NewRecorderMock(t), nil, nil)
			service.now = func() time.Time { return now }

			email := strings.ToLower(strings.TrimSpace(tt.input.Email))
			isPrivate := tt.input.IsPrivateEmail || domainidentity.IsPrivateRelayEmail(email)
			verifiedEmail := ""
			if tt.input.EmailVerified {
				verifiedEmail = email
			}
			authoritative := verifiedEmail != "" && !isPrivate

			if tt.signupMode == domainuser.SignupModeInvited {
				signInRepository.EXPECT().GetUserByIdentity(mock.Anything, mock.Anything).Return(domainuser.User{}, domainuser.ErrUserNotFound).Once()
				if authoritative {
					knownEmail := domainuser.User{}
					knownEmailErr := domainuser.ErrUserNotFound
					if tt.existingMember || tt.existingPlaceholder {
						knownEmail = domainuser.User{ID: personID, Email: verifiedEmail, HasIdentity: tt.existingMember}
						knownEmailErr = nil
					}
					userRepository.EXPECT().GetUserByEmail(mock.Anything, mock.Anything).Return(knownEmail, knownEmailErr).Once()

					owner := domainuser.User{}
					ownerErr := domainuser.ErrUserNotFound
					if tt.existingMember {
						owner = domainuser.User{ID: personID, Email: verifiedEmail, HasIdentity: true}
						ownerErr = nil
					}
					signInRepository.EXPECT().GetUserByAuthoritativeEmail(mock.Anything, mock.Anything).Return(owner, ownerErr).Once()
				}
				if tt.currentInvite {
					inviteRepository.EXPECT().GetGroupByInviteToken(mock.Anything, "invite-token").Return(domaingroup.Group{}, nil).Once()
				}
			}

			if tt.wantErr == nil {
				signInRepository.EXPECT().ResolveSignIn(mock.Anything, mock.MatchedBy(func(input domainidentity.ResolveInput) bool {
					return input.Identity.NormalizedProvider() == domainidentity.ProviderApple &&
						input.Identity.NormalizedSubject() == "apple-subject" &&
						input.Identity.NormalizedEmail() == email &&
						input.Identity.EmailAuthoritative == authoritative &&
						input.Identity.IsPrivateEmail == isPrivate &&
						input.NewUser.Name == tt.wantName
				})).Return(domainidentity.Resolved{
					Identity: domainidentity.Identity{ID: uuid.MustParse("0195df03-b401-7000-8000-00000000a002")},
					User:     domainuser.User{ID: personID, Email: "person@example.com", Name: tt.wantName, HasIdentity: true},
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
