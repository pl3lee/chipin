package auth

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"
	"github.com/google/uuid"
	domainapikey "github.com/pl3lee/chipin/api/internal/domain/api_key"
	domaingroup "github.com/pl3lee/chipin/api/internal/domain/group"
	domainidentity "github.com/pl3lee/chipin/api/internal/domain/identity"
	domainsession "github.com/pl3lee/chipin/api/internal/domain/session"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"
)

func stringPtr(value string) *string {
	return &value
}

func TestAuthServiceImpl_LoginWithGoogle(t *testing.T) {
	t.Parallel()

	ctx := context.Background()
	now := time.Date(2026, 3, 28, 23, 0, 0, 0, time.UTC)
	sessionTTL := 24 * time.Hour

	tests := []struct {
		name      string
		input     LoginWithGoogleInput
		setup     func(*SignInIdentityRepositoryMock, *SessionRepositoryMock)
		assertion func(*testing.T, LoginWithGoogleOutput, error)
	}{
		{
			name:  "invalid google subject",
			input: LoginWithGoogleInput{GoogleSubject: "", Email: "billy@example.com"},
			assertion: func(t *testing.T, _ LoginWithGoogleOutput, err error) {
				require.ErrorIs(t, err, domainuser.ErrInvalidGoogleSubject)
			},
		},
		{
			name:  "invalid email",
			input: LoginWithGoogleInput{GoogleSubject: "google-sub", Email: "not-an-email"},
			assertion: func(t *testing.T, _ LoginWithGoogleOutput, err error) {
				require.ErrorIs(t, err, domainuser.ErrInvalidEmail)
			},
		},
		{
			name:  "sign in without a verified email",
			input: LoginWithGoogleInput{GoogleSubject: "google-sub", Name: "Person"},
			setup: func(signInRepository *SignInIdentityRepositoryMock, sessionRepository *SessionRepositoryMock) {
				signInRepository.EXPECT().ResolveSignIn(mock.Anything, mock.MatchedBy(func(input domainidentity.ResolveInput) bool {
					return input.Identity.Provider == domainidentity.ProviderGoogle &&
						input.Identity.Subject == "google-sub" &&
						input.Identity.Email == "" &&
						!input.Identity.EmailAuthoritative &&
						input.NewUser.Name == "Person"
				})).Return(domainidentity.Resolved{User: domainuser.User{ID: uuid.MustParse("0195df03-b401-7000-8000-000000000005"), HasIdentity: true}}, nil)
				sessionRepository.EXPECT().CreateSession(mock.Anything, mock.Anything).RunAndReturn(func(_ context.Context, input domainsession.Session) (domainsession.Session, error) {
					return input, nil
				})
			},
			assertion: func(t *testing.T, out LoginWithGoogleOutput, err error) {
				require.NoError(t, err)
				require.NotEmpty(t, out.SessionToken)
				require.Equal(t, uuid.MustParse("0195df03-b401-7000-8000-000000000005"), out.User.ID)
			},
		},
		{
			name:  "existing user success",
			input: LoginWithGoogleInput{GoogleSubject: "google-sub", Email: "billy@example.com", EmailVerified: true, EmailAuthoritative: true, Name: "Billy"},
			setup: func(signInRepository *SignInIdentityRepositoryMock, sessionRepository *SessionRepositoryMock) {
				storedUser := domainuser.User{ID: uuid.MustParse("0195df03-b401-7000-8000-000000000001"), HasIdentity: true, Email: "billy@example.com", Name: "Billy"}
				signInRepository.EXPECT().ResolveSignIn(mock.Anything, mock.MatchedBy(func(input domainidentity.ResolveInput) bool {
					return input.Identity.Subject == "google-sub" &&
						input.Identity.Email == "billy@example.com" &&
						input.Identity.EmailVerified &&
						input.Identity.EmailAuthoritative &&
						input.NewUser.ID != uuid.Nil &&
						input.NewUser.Name == "Billy" &&
						input.NewUser.DefaultCurrency == "USD" &&
						input.NewUser.CreatedAt.Equal(now) &&
						input.NewUser.UpdatedAt.Equal(now)
				})).Return(domainidentity.Resolved{User: storedUser}, nil)
				sessionRepository.EXPECT().CreateSession(mock.Anything, mock.MatchedBy(func(input domainsession.Session) bool {
					return input.UserID == storedUser.ID && input.TokenHash != "" && input.ExpiresAt.Equal(now.Add(sessionTTL)) && input.CreatedAt.Equal(now)
				})).RunAndReturn(func(_ context.Context, input domainsession.Session) (domainsession.Session, error) {
					return input, nil
				})
			},
			assertion: func(t *testing.T, out LoginWithGoogleOutput, err error) {
				require.NoError(t, err)
				require.NotEmpty(t, out.SessionToken)
				require.Empty(t, cmp.Diff(LoginWithGoogleOutput{
					User:         domainuser.User{ID: uuid.MustParse("0195df03-b401-7000-8000-000000000001"), HasIdentity: true, Email: "billy@example.com", Name: "Billy"},
					Session:      out.Session,
					SessionToken: out.SessionToken,
				}, out))
			},
		},
		{
			name:  "create new user success",
			input: LoginWithGoogleInput{GoogleSubject: "google-sub-new", Email: "new@example.com", EmailVerified: true, Name: "New User", AvatarURL: "https://example.com/avatar.png"},
			setup: func(signInRepository *SignInIdentityRepositoryMock, sessionRepository *SessionRepositoryMock) {
				createdUser := domainuser.User{ID: uuid.MustParse("0195df03-b401-7000-8000-000000000002"), HasIdentity: true, Email: "new@example.com", Name: "New User", AvatarURL: "https://example.com/avatar.png", DefaultCurrency: "USD", CreatedAt: now, UpdatedAt: now}
				signInRepository.EXPECT().ResolveSignIn(mock.Anything, mock.MatchedBy(func(input domainidentity.ResolveInput) bool {
					return input.Identity.Subject == "google-sub-new" &&
						input.Identity.Email == "new@example.com" &&
						!input.Identity.EmailAuthoritative &&
						input.NewUser.Name == "New User" &&
						input.NewUser.AvatarURL == "https://example.com/avatar.png" &&
						input.NewUser.DefaultCurrency == "USD" &&
						input.NewUser.CreatedAt.Equal(now) &&
						input.NewUser.UpdatedAt.Equal(now)
				})).Return(domainidentity.Resolved{User: createdUser}, nil)
				sessionRepository.EXPECT().CreateSession(mock.Anything, mock.Anything).RunAndReturn(func(_ context.Context, input domainsession.Session) (domainsession.Session, error) {
					return input, nil
				})
			},
			assertion: func(t *testing.T, out LoginWithGoogleOutput, err error) {
				require.NoError(t, err)
				require.NotEmpty(t, out.SessionToken)
				require.Empty(t, cmp.Diff(LoginWithGoogleOutput{
					User:         domainuser.User{ID: uuid.MustParse("0195df03-b401-7000-8000-000000000002"), HasIdentity: true, Email: "new@example.com", Name: "New User", AvatarURL: "https://example.com/avatar.png", DefaultCurrency: "USD", CreatedAt: now, UpdatedAt: now},
					Session:      out.Session,
					SessionToken: out.SessionToken,
				}, out))
			},
		},
		{
			name:  "missing google name falls back to the email local part",
			input: LoginWithGoogleInput{GoogleSubject: "google-sub", Email: "Grandma@Example.com", EmailVerified: true, Name: "   "},
			setup: func(signInRepository *SignInIdentityRepositoryMock, sessionRepository *SessionRepositoryMock) {
				signInRepository.EXPECT().ResolveSignIn(mock.Anything, mock.MatchedBy(func(input domainidentity.ResolveInput) bool {
					return input.NewUser.Name == "grandma" && input.Identity.Email == "grandma@example.com"
				})).Return(domainidentity.Resolved{User: domainuser.User{ID: uuid.MustParse("0195df03-b401-7000-8000-000000000004"), HasIdentity: true}}, nil)
				sessionRepository.EXPECT().CreateSession(mock.Anything, mock.Anything).RunAndReturn(func(_ context.Context, input domainsession.Session) (domainsession.Session, error) {
					return input, nil
				})
			},
			assertion: func(t *testing.T, out LoginWithGoogleOutput, err error) {
				require.NoError(t, err)
				require.Equal(t, uuid.MustParse("0195df03-b401-7000-8000-000000000004"), out.User.ID)
			},
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			signInRepository := NewSignInIdentityRepositoryMock(t)
			sessionRepository := NewSessionRepositoryMock(t)
			if tt.setup != nil {
				tt.setup(signInRepository, sessionRepository)
			}

			service := &AuthServiceImpl{
				signInRepository:  signInRepository,
				sessionRepository: sessionRepository,
				sessionTTL:        sessionTTL,
				now:               func() time.Time { return now },
			}

			out, err := service.LoginWithGoogle(ctx, tt.input)
			tt.assertion(t, out, err)
		})
	}
}

func TestAuthServiceImpl_LoginWithGoogleInvitedOnly(t *testing.T) {
	t.Parallel()

	ctx := context.Background()
	now := time.Date(2026, 7, 19, 12, 0, 0, 0, time.UTC)
	sessionTTL := 24 * time.Hour
	personID := uuid.MustParse("0195df03-b401-7000-8000-000000000010")

	allowedEmails, err := domainuser.ParseSignupAllowlist("@home.example.com")
	require.NoError(t, err)
	signupPolicy := domainuser.SignupPolicy{Mode: domainuser.SignupModeInvited, AllowedEmails: allowedEmails}

	allowSignIn := func(signInRepository *SignInIdentityRepositoryMock, sessionRepository *SessionRepositoryMock) {
		signInRepository.EXPECT().ResolveSignIn(mock.Anything, mock.Anything).
			Return(domainidentity.Resolved{User: domainuser.User{ID: personID, HasIdentity: true}}, nil)
		sessionRepository.EXPECT().CreateSession(mock.Anything, mock.Anything).
			RunAndReturn(func(_ context.Context, input domainsession.Session) (domainsession.Session, error) {
				return input, nil
			})
	}
	noSuchPerson := func(userRepository *UserRepositoryMock, signInRepository *SignInIdentityRepositoryMock) {
		signInRepository.EXPECT().GetUserByIdentity(mock.Anything, mock.Anything).
			Return(domainuser.User{}, domainuser.ErrUserNotFound)
		userRepository.EXPECT().GetUserByEmail(mock.Anything, mock.Anything).
			Return(domainuser.User{}, domainuser.ErrUserNotFound)
	}

	tests := []struct {
		name    string
		input   LoginWithGoogleInput
		setup   func(*UserRepositoryMock, *SignInIdentityRepositoryMock, *InviteRepositoryMock, *SessionRepositoryMock)
		wantErr error
	}{
		{
			name:  "a placeholder with the email may sign up",
			input: LoginWithGoogleInput{GoogleSubject: "google-grandma", Email: "grandma@example.com", EmailVerified: true, Name: "Grandma"},
			setup: func(userRepository *UserRepositoryMock, signInRepository *SignInIdentityRepositoryMock, _ *InviteRepositoryMock, sessionRepository *SessionRepositoryMock) {
				signInRepository.EXPECT().GetUserByIdentity(mock.Anything, mock.Anything).
					Return(domainuser.User{}, domainuser.ErrUserNotFound)
				userRepository.EXPECT().GetUserByEmail(mock.Anything, mock.Anything).
					Return(domainuser.User{ID: personID, Email: "grandma@example.com"}, nil)
				allowSignIn(signInRepository, sessionRepository)
			},
		},
		{
			name:  "a current invite may sign up",
			input: LoginWithGoogleInput{GoogleSubject: "google-friend", Email: "friend@example.com", EmailVerified: true, InviteToken: "invite-token"},
			setup: func(userRepository *UserRepositoryMock, signInRepository *SignInIdentityRepositoryMock, inviteRepository *InviteRepositoryMock, sessionRepository *SessionRepositoryMock) {
				noSuchPerson(userRepository, signInRepository)
				inviteRepository.EXPECT().GetGroupByInviteToken(mock.Anything, "invite-token").Return(domaingroup.Group{}, nil)
				allowSignIn(signInRepository, sessionRepository)
			},
		},
		{
			name:  "an allowed domain may sign up",
			input: LoginWithGoogleInput{GoogleSubject: "google-neighbour", Email: "neighbour@home.example.com", EmailVerified: true},
			setup: func(userRepository *UserRepositoryMock, signInRepository *SignInIdentityRepositoryMock, _ *InviteRepositoryMock, sessionRepository *SessionRepositoryMock) {
				noSuchPerson(userRepository, signInRepository)
				allowSignIn(signInRepository, sessionRepository)
			},
		},
		{
			name:  "an existing account always signs in",
			input: LoginWithGoogleInput{GoogleSubject: "google-existing", Email: "stranger@example.com", EmailVerified: true},
			setup: func(_ *UserRepositoryMock, signInRepository *SignInIdentityRepositoryMock, _ *InviteRepositoryMock, sessionRepository *SessionRepositoryMock) {
				signInRepository.EXPECT().GetUserByIdentity(mock.Anything, mock.Anything).
					Return(domainuser.User{ID: personID, HasIdentity: true}, nil)
				allowSignIn(signInRepository, sessionRepository)
			},
		},
		{
			name:  "a stranger without an invite is refused",
			input: LoginWithGoogleInput{GoogleSubject: "google-stranger", Email: "stranger@example.com", EmailVerified: true},
			setup: func(userRepository *UserRepositoryMock, signInRepository *SignInIdentityRepositoryMock, _ *InviteRepositoryMock, _ *SessionRepositoryMock) {
				noSuchPerson(userRepository, signInRepository)
			},
			wantErr: domainuser.ErrSignupClosed,
		},
		{
			name:  "another account's email is refused",
			input: LoginWithGoogleInput{GoogleSubject: "google-newcomer", Email: "member@example.com", EmailVerified: true},
			setup: func(userRepository *UserRepositoryMock, signInRepository *SignInIdentityRepositoryMock, _ *InviteRepositoryMock, _ *SessionRepositoryMock) {
				signInRepository.EXPECT().GetUserByIdentity(mock.Anything, mock.Anything).
					Return(domainuser.User{}, domainuser.ErrUserNotFound)
				userRepository.EXPECT().GetUserByEmail(mock.Anything, mock.Anything).
					Return(domainuser.User{ID: personID, Email: "member@example.com", HasIdentity: true}, nil)
			},
			wantErr: domainuser.ErrSignupClosed,
		},
		{
			name:  "an authoritative sign-in links a member who holds the address",
			input: LoginWithGoogleInput{GoogleSubject: "google-newcomer", Email: "member@gmail.com", EmailVerified: true, EmailAuthoritative: true},
			setup: func(userRepository *UserRepositoryMock, signInRepository *SignInIdentityRepositoryMock, _ *InviteRepositoryMock, sessionRepository *SessionRepositoryMock) {
				signInRepository.EXPECT().GetUserByIdentity(mock.Anything, mock.Anything).
					Return(domainuser.User{}, domainuser.ErrUserNotFound)
				userRepository.EXPECT().GetUserByEmail(mock.Anything, mock.Anything).
					Return(domainuser.User{ID: personID, Email: "member@gmail.com", HasIdentity: true}, nil)
				signInRepository.EXPECT().GetUserByAuthoritativeEmail(mock.Anything, mock.Anything).
					Return(domainuser.User{ID: personID, Email: "member@gmail.com", HasIdentity: true}, nil)
				allowSignIn(signInRepository, sessionRepository)
			},
		},
		{
			name:  "an archived group's invite is refused",
			input: LoginWithGoogleInput{GoogleSubject: "google-stranger", Email: "stranger@example.com", EmailVerified: true, InviteToken: "archived-token"},
			setup: func(userRepository *UserRepositoryMock, signInRepository *SignInIdentityRepositoryMock, inviteRepository *InviteRepositoryMock, _ *SessionRepositoryMock) {
				noSuchPerson(userRepository, signInRepository)
				inviteRepository.EXPECT().GetGroupByInviteToken(mock.Anything, "archived-token").
					Return(domaingroup.Group{ArchivedAt: &now}, nil)
			},
			wantErr: domainuser.ErrSignupClosed,
		},
		{
			name:  "an expired invite is refused",
			input: LoginWithGoogleInput{GoogleSubject: "google-stranger", Email: "stranger@example.com", EmailVerified: true, InviteToken: "rotated-token"},
			setup: func(userRepository *UserRepositoryMock, signInRepository *SignInIdentityRepositoryMock, inviteRepository *InviteRepositoryMock, _ *SessionRepositoryMock) {
				noSuchPerson(userRepository, signInRepository)
				inviteRepository.EXPECT().GetGroupByInviteToken(mock.Anything, "rotated-token").
					Return(domaingroup.Group{}, domaingroup.ErrInviteNotFound)
			},
			wantErr: domainuser.ErrSignupClosed,
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			userRepository := NewUserRepositoryMock(t)
			signInRepository := NewSignInIdentityRepositoryMock(t)
			inviteRepository := NewInviteRepositoryMock(t)
			sessionRepository := NewSessionRepositoryMock(t)
			tt.setup(userRepository, signInRepository, inviteRepository, sessionRepository)

			service := &AuthServiceImpl{
				userRepository:    userRepository,
				signInRepository:  signInRepository,
				sessionRepository: sessionRepository,
				inviteRepository:  inviteRepository,
				signupPolicy:      signupPolicy,
				sessionTTL:        sessionTTL,
				now:               func() time.Time { return now },
			}

			out, err := service.LoginWithGoogle(ctx, tt.input)
			if tt.wantErr != nil {
				require.ErrorIs(t, err, tt.wantErr)
				require.Empty(t, out.SessionToken)
				return
			}

			require.NoError(t, err)
			require.NotEmpty(t, out.SessionToken)
		})
	}
}

func TestAuthServiceImpl_CreateTestSessionInvitedOnly(t *testing.T) {
	t.Parallel()

	ctx := context.Background()
	now := time.Date(2026, 7, 19, 12, 0, 0, 0, time.UTC)

	allowedEmails, err := domainuser.ParseSignupAllowlist("e2e@example.com")
	require.NoError(t, err)

	userRepository := NewUserRepositoryMock(t)
	signInRepository := NewSignInIdentityRepositoryMock(t)
	signInRepository.EXPECT().GetUserByIdentity(mock.Anything, mock.Anything).
		Return(domainuser.User{}, domainuser.ErrUserNotFound)
	userRepository.EXPECT().GetUserByEmail(mock.Anything, mock.Anything).
		Return(domainuser.User{}, domainuser.ErrUserNotFound)
	signInRepository.EXPECT().GetUserByAuthoritativeEmail(mock.Anything, mock.Anything).
		Return(domainuser.User{}, domainuser.ErrUserNotFound)

	service := &AuthServiceImpl{
		userRepository:   userRepository,
		signInRepository: signInRepository,
		signupPolicy:     domainuser.SignupPolicy{Mode: domainuser.SignupModeInvited, AllowedEmails: allowedEmails},
		now:              func() time.Time { return now },
	}

	_, err = service.CreateTestSession(ctx, CreateTestSessionInput{Email: "stranger@example.com"})
	require.ErrorIs(t, err, domainuser.ErrSignupClosed)
}

func TestAuthServiceImpl_LoginWithGoogleInviteLookupFailureIsNotSignupClosed(t *testing.T) {
	t.Parallel()

	ctx := context.Background()
	now := time.Date(2026, 7, 19, 12, 0, 0, 0, time.UTC)

	userRepository := NewUserRepositoryMock(t)
	signInRepository := NewSignInIdentityRepositoryMock(t)
	signInRepository.EXPECT().GetUserByIdentity(mock.Anything, mock.Anything).
		Return(domainuser.User{}, domainuser.ErrUserNotFound)
	userRepository.EXPECT().GetUserByEmail(mock.Anything, mock.Anything).
		Return(domainuser.User{}, domainuser.ErrUserNotFound)

	inviteRepository := NewInviteRepositoryMock(t)
	inviteRepository.EXPECT().GetGroupByInviteToken(mock.Anything, "invite-token").
		Return(domaingroup.Group{}, errors.New("invite lookup unavailable"))

	service := &AuthServiceImpl{
		userRepository:   userRepository,
		signInRepository: signInRepository,
		inviteRepository: inviteRepository,
		signupPolicy:     domainuser.SignupPolicy{Mode: domainuser.SignupModeInvited},
		sessionTTL:       24 * time.Hour,
		now:              func() time.Time { return now },
	}

	_, err := service.LoginWithGoogle(ctx, LoginWithGoogleInput{
		GoogleSubject: "google-friend",
		Email:         "friend@example.com",
		EmailVerified: true,
		InviteToken:   "invite-token",
	})
	require.Error(t, err)
	require.NotErrorIs(t, err, domainuser.ErrSignupClosed)
}

func TestAuthServiceImpl_CreateTestSession(t *testing.T) {
	t.Parallel()

	ctx := context.Background()
	now := time.Date(2026, 3, 28, 23, 0, 0, 0, time.UTC)
	sessionTTL := 24 * time.Hour

	signInRepository := NewSignInIdentityRepositoryMock(t)
	userRepository := NewUserRepositoryMock(t)
	sessionRepository := NewSessionRepositoryMock(t)
	createdUser := domainuser.User{ID: uuid.MustParse("0195df03-b401-7000-8000-000000000003"), HasIdentity: true, Email: "e2e@example.com", Name: "E2E User", DefaultCurrency: "USD", CreatedAt: now, UpdatedAt: now, OnboardedAt: now}
	signInRepository.EXPECT().GetUserByIdentity(mock.Anything, mock.Anything).Return(domainuser.User{}, domainuser.ErrUserNotFound)
	signInRepository.EXPECT().ResolveSignIn(mock.Anything, mock.MatchedBy(func(input domainidentity.ResolveInput) bool {
		return input.Identity.Provider == domainidentity.ProviderGoogle &&
			input.Identity.Subject == "test:e2e@example.com" &&
			input.Identity.Email == "e2e@example.com" &&
			input.Identity.EmailVerified &&
			input.Identity.EmailAuthoritative &&
			input.NewUser.ID != uuid.Nil &&
			input.NewUser.Name == "E2E User" &&
			input.NewUser.DefaultCurrency == "USD" &&
			// A person the call creates is complete unless the caller asked
			// for the first-run flow.
			input.NewUser.OnboardedAt.Equal(now) &&
			input.NewUser.CreatedAt.Equal(now) &&
			input.NewUser.UpdatedAt.Equal(now)
	})).Return(domainidentity.Resolved{User: createdUser}, nil)
	sessionRepository.EXPECT().CreateSession(mock.Anything, mock.Anything).RunAndReturn(func(_ context.Context, input domainsession.Session) (domainsession.Session, error) {
		return input, nil
	})

	service := &AuthServiceImpl{
		userRepository:    userRepository,
		signInRepository:  signInRepository,
		sessionRepository: sessionRepository,
		sessionTTL:        sessionTTL,
		now:               func() time.Time { return now },
	}

	out, err := service.CreateTestSession(ctx, CreateTestSessionInput{Email: "e2e@example.com", Name: "E2E User"})
	require.NoError(t, err)
	require.NotEmpty(t, out.SessionToken)
	require.Empty(t, cmp.Diff(CreateTestSessionOutput{User: createdUser, Session: out.Session, SessionToken: out.SessionToken}, out))
}

func TestAuthServiceImpl_CreateTestSessionAsksForANewPerson(t *testing.T) {
	t.Parallel()

	ctx := context.Background()
	now := time.Date(2026, 3, 28, 23, 0, 0, 0, time.UTC)

	signInRepository := NewSignInIdentityRepositoryMock(t)
	userRepository := NewUserRepositoryMock(t)
	sessionRepository := NewSessionRepositoryMock(t)
	createdUser := domainuser.User{ID: uuid.MustParse("0195df03-b401-7000-8000-000000000004"), HasIdentity: true, Email: "new@example.com", Name: "New Person", DefaultCurrency: "USD", CreatedAt: now, UpdatedAt: now}
	signInRepository.EXPECT().GetUserByIdentity(mock.Anything, mock.Anything).Return(domainuser.User{}, domainuser.ErrUserNotFound)
	signInRepository.EXPECT().ResolveSignIn(mock.Anything, mock.MatchedBy(func(input domainidentity.ResolveInput) bool {
		return input.NewUser.OnboardedAt.IsZero()
	})).Return(domainidentity.Resolved{User: createdUser}, nil)
	sessionRepository.EXPECT().CreateSession(mock.Anything, mock.Anything).RunAndReturn(func(_ context.Context, input domainsession.Session) (domainsession.Session, error) {
		return input, nil
	})

	service := &AuthServiceImpl{
		userRepository:    userRepository,
		signInRepository:  signInRepository,
		sessionRepository: sessionRepository,
		sessionTTL:        24 * time.Hour,
		now:               func() time.Time { return now },
	}

	out, err := service.CreateTestSession(ctx, CreateTestSessionInput{Email: "new@example.com", Name: "New Person", NeedsOnboarding: true})
	require.NoError(t, err)
	require.Empty(t, cmp.Diff(CreateTestSessionOutput{User: createdUser, Session: out.Session, SessionToken: out.SessionToken}, out))
}

func TestAuthServiceImpl_CreateTestSessionKeepsAnExistingPersonsOnboardingState(t *testing.T) {
	t.Parallel()

	ctx := context.Background()
	now := time.Date(2026, 3, 28, 23, 0, 0, 0, time.UTC)

	tests := []struct {
		name            string
		person          domainuser.User
		needsOnboarding bool
		want            bool
	}{
		{
			name:            "a complete person stays complete",
			person:          domainuser.User{ID: uuid.MustParse("0195df03-b401-7000-8000-000000000006"), HasIdentity: true, Email: "done@example.com", Name: "Done Person", DefaultCurrency: "USD", OnboardedAt: now},
			needsOnboarding: true,
			want:            false,
		},
		{
			name:            "an unfinished person stays unfinished",
			person:          domainuser.User{ID: uuid.MustParse("0195df03-b401-7000-8000-000000000007"), HasIdentity: true, Email: "fresh@example.com", Name: "Fresh Person", DefaultCurrency: "USD"},
			needsOnboarding: false,
			want:            true,
		},
	}

	for _, testCase := range tests {
		t.Run(testCase.name, func(t *testing.T) {
			t.Parallel()

			signInRepository := NewSignInIdentityRepositoryMock(t)
			sessionRepository := NewSessionRepositoryMock(t)
			// No user repository call is expected: the flag decides a person the
			// call creates, never one it finds.
			signInRepository.EXPECT().GetUserByIdentity(mock.Anything, mock.Anything).Return(testCase.person, nil)
			sessionRepository.EXPECT().CreateSession(mock.Anything, mock.Anything).RunAndReturn(func(_ context.Context, input domainsession.Session) (domainsession.Session, error) {
				return input, nil
			})

			service := &AuthServiceImpl{
				userRepository:    NewUserRepositoryMock(t),
				signInRepository:  signInRepository,
				sessionRepository: sessionRepository,
				sessionTTL:        24 * time.Hour,
				now:               func() time.Time { return now },
			}

			out, err := service.CreateTestSession(ctx, CreateTestSessionInput{Email: testCase.person.Email, Name: "Test Person", NeedsOnboarding: testCase.needsOnboarding})
			require.NoError(t, err)
			require.Equal(t, testCase.person.ID, out.User.ID)
			require.Equal(t, testCase.want, out.User.NeedsOnboarding())
		})
	}
}

func TestAuthServiceImpl_Logout(t *testing.T) {
	t.Parallel()

	ctx := context.Background()
	input := LogoutInput{Session: domainsession.Session{ID: uuid.MustParse("0195df03-b401-7000-8000-000000000005"), TokenHash: "token-hash"}}

	tests := []struct {
		name      string
		setup     func(*SessionRepositoryMock)
		assertion func(*testing.T, LogoutOutput, error)
	}{
		{
			name: "revoke failure",
			setup: func(sessionRepository *SessionRepositoryMock) {
				sessionRepository.EXPECT().RevokeSession(mock.Anything, input.Session).Return(domainsession.Session{}, assert.AnError)
			},
			assertion: func(t *testing.T, _ LogoutOutput, err error) {
				require.Error(t, err)
			},
		},
		{
			name: "success",
			setup: func(sessionRepository *SessionRepositoryMock) {
				revoked := input.Session
				now := time.Now().UTC()
				revoked.RevokedAt = &now
				sessionRepository.EXPECT().RevokeSession(mock.Anything, input.Session).Return(revoked, nil)
			},
			assertion: func(t *testing.T, out LogoutOutput, err error) {
				require.NoError(t, err)
				require.NotNil(t, out.Session.RevokedAt)
			},
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			sessionRepository := NewSessionRepositoryMock(t)
			if tt.setup != nil {
				tt.setup(sessionRepository)
			}

			service := &AuthServiceImpl{sessionRepository: sessionRepository}
			out, err := service.Logout(ctx, input)
			tt.assertion(t, out, err)
		})
	}
}

func TestAuthServiceImpl_UpdateMe(t *testing.T) {
	t.Parallel()

	ctx := context.Background()
	now := time.Date(2026, 3, 28, 23, 0, 0, 0, time.UTC)
	userID := uuid.MustParse("0195df03-b401-7000-8000-000000000006")

	tests := []struct {
		name      string
		input     UpdateMeInput
		setup     func(*UserRepositoryMock)
		assertion func(*testing.T, UpdateMeOutput, error)
	}{
		{
			name:  "rejects a currency that is not three uppercase letters",
			input: UpdateMeInput{UserID: userID, DefaultCurrency: stringPtr("dollars")},
			assertion: func(t *testing.T, _ UpdateMeOutput, err error) {
				require.ErrorIs(t, err, domainuser.ErrInvalidCurrency)
			},
		},
		{
			name:  "rejects a lowercase currency",
			input: UpdateMeInput{UserID: userID, DefaultCurrency: stringPtr("usd")},
			assertion: func(t *testing.T, _ UpdateMeOutput, err error) {
				require.ErrorIs(t, err, domainuser.ErrInvalidCurrency)
			},
		},
		{
			name:  "rejects a blank name",
			input: UpdateMeInput{UserID: userID, Name: stringPtr("   ")},
			assertion: func(t *testing.T, _ UpdateMeOutput, err error) {
				require.ErrorIs(t, err, domainuser.ErrInvalidName)
			},
		},
		{
			name:  "updates name and currency",
			input: UpdateMeInput{UserID: userID, Name: stringPtr("  Alex Rivera  "), DefaultCurrency: stringPtr(" EUR ")},
			setup: func(userRepository *UserRepositoryMock) {
				userRepository.EXPECT().UpdateUser(mock.Anything, domainuser.User{ID: userID, Name: "Alex Rivera", DefaultCurrency: "EUR", UpdatedAt: now}).Return(domainuser.User{
					ID: userID, Name: "Alex Rivera", Email: "alex@example.com", DefaultCurrency: "EUR", UpdatedAt: now,
				}, nil)
			},
			assertion: func(t *testing.T, out UpdateMeOutput, err error) {
				require.NoError(t, err)
				require.Empty(t, cmp.Diff(UpdateMeOutput{
					User: domainuser.User{ID: userID, Name: "Alex Rivera", Email: "alex@example.com", DefaultCurrency: "EUR", UpdatedAt: now},
				}, out))
			},
		},
		{
			name:  "leaves omitted fields untouched",
			input: UpdateMeInput{UserID: userID, Name: stringPtr("Sam")},
			setup: func(userRepository *UserRepositoryMock) {
				userRepository.EXPECT().UpdateUser(mock.Anything, domainuser.User{ID: userID, Name: "Sam", UpdatedAt: now}).Return(domainuser.User{ID: userID, Name: "Sam", DefaultCurrency: "USD"}, nil)
			},
			assertion: func(t *testing.T, out UpdateMeOutput, err error) {
				require.NoError(t, err)
				require.Equal(t, "USD", out.User.DefaultCurrency)
			},
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			userRepository := NewUserRepositoryMock(t)
			if tt.setup != nil {
				tt.setup(userRepository)
			}

			service := &AuthServiceImpl{
				userRepository: userRepository,
				now:            func() time.Time { return now },
			}

			out, err := service.UpdateMe(ctx, tt.input)
			tt.assertion(t, out, err)
		})
	}
}

func TestAuthServiceImpl_Authenticate(t *testing.T) {
	t.Parallel()

	ctx := context.Background()
	now := time.Date(2026, 3, 28, 23, 0, 0, 0, time.UTC)
	sessionToken := "plain-token"
	tokenHash := hashToken(sessionToken)
	userID := uuid.MustParse("0195df03-b401-7000-8000-000000000006")
	validSession := domainsession.Session{ID: uuid.MustParse("0195df03-b401-7000-8000-000000000007"), UserID: userID, TokenHash: tokenHash, CreatedAt: now, ExpiresAt: now.Add(time.Hour)}
	validUser := domainuser.User{ID: userID, Email: "billy@example.com", HasIdentity: true}

	tests := []struct {
		name      string
		setup     func(*UserRepositoryMock, *SessionRepositoryMock)
		assertion func(*testing.T, AuthenticateOutput, error)
	}{
		{
			name: "session lookup failure",
			setup: func(_ *UserRepositoryMock, sessionRepository *SessionRepositoryMock) {
				sessionRepository.EXPECT().GetSessionByTokenHash(mock.Anything, domainsession.Session{TokenHash: tokenHash}).Return(domainsession.Session{}, domainsession.ErrSessionNotFound)
			},
			assertion: func(t *testing.T, _ AuthenticateOutput, err error) {
				require.ErrorIs(t, err, domainsession.ErrInvalidSession)
			},
		},
		{
			name: "expired session",
			setup: func(_ *UserRepositoryMock, sessionRepository *SessionRepositoryMock) {
				expiredSession := validSession
				expiredSession.ExpiresAt = now.Add(-time.Minute)
				sessionRepository.EXPECT().GetSessionByTokenHash(mock.Anything, domainsession.Session{TokenHash: tokenHash}).Return(expiredSession, nil)
			},
			assertion: func(t *testing.T, _ AuthenticateOutput, err error) {
				require.ErrorIs(t, err, domainsession.ErrInvalidSession)
			},
		},
		{
			name: "user lookup failure",
			setup: func(userRepository *UserRepositoryMock, sessionRepository *SessionRepositoryMock) {
				sessionRepository.EXPECT().GetSessionByTokenHash(mock.Anything, domainsession.Session{TokenHash: tokenHash}).Return(validSession, nil)
				userRepository.EXPECT().GetUserByID(mock.Anything, domainuser.User{ID: userID}).Return(domainuser.User{}, domainuser.ErrUserNotFound)
			},
			assertion: func(t *testing.T, _ AuthenticateOutput, err error) {
				require.ErrorIs(t, err, domainsession.ErrInvalidSession)
			},
		},
		{
			name: "success",
			setup: func(userRepository *UserRepositoryMock, sessionRepository *SessionRepositoryMock) {
				sessionRepository.EXPECT().GetSessionByTokenHash(mock.Anything, domainsession.Session{TokenHash: tokenHash}).Return(validSession, nil)
				userRepository.EXPECT().GetUserByID(mock.Anything, domainuser.User{ID: userID}).Return(validUser, nil)
			},
			assertion: func(t *testing.T, out AuthenticateOutput, err error) {
				require.NoError(t, err)
				require.Empty(t, cmp.Diff(AuthenticateOutput{
					User:    validUser,
					Session: validSession,
				}, out))
			},
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			userRepository := NewUserRepositoryMock(t)
			sessionRepository := NewSessionRepositoryMock(t)
			if tt.setup != nil {
				tt.setup(userRepository, sessionRepository)
			}

			service := &AuthServiceImpl{
				userRepository:    userRepository,
				sessionRepository: sessionRepository,
				now:               func() time.Time { return now },
			}

			out, err := service.Authenticate(ctx, AuthenticateInput{SessionToken: sessionToken})
			tt.assertion(t, out, err)
		})
	}
}

func TestAuthServiceImpl_AuthenticateWithAPIKey(t *testing.T) {
	t.Parallel()

	ctx := context.Background()
	now := time.Date(2026, 3, 28, 23, 0, 0, 0, time.UTC)
	rawAPIKey := "cik_plain-api-key"
	tokenHash := hashToken(rawAPIKey)
	userID := uuid.MustParse("0195df03-b401-7000-8000-000000000010")
	validAPIKey := domainapikey.APIKey{
		ID:        uuid.MustParse("0195df03-b401-7000-8000-000000000011"),
		UserID:    userID,
		Name:      "Claude Code",
		TokenHash: tokenHash,
		Prefix:    "cik_plain-a",
		CreatedAt: now,
	}
	validUser := domainuser.User{ID: userID, Email: "api@example.com", HasIdentity: true}

	tests := []struct {
		name      string
		setup     func(*UserRepositoryMock, *APIKeyRepositoryMock)
		assertion func(*testing.T, AuthenticateOutput, error)
	}{
		{
			name: "api key lookup failure",
			setup: func(_ *UserRepositoryMock, apiKeyRepository *APIKeyRepositoryMock) {
				apiKeyRepository.EXPECT().GetAPIKeyByTokenHash(mock.Anything, domainapikey.APIKey{TokenHash: tokenHash}).Return(domainapikey.APIKey{}, domainapikey.ErrAPIKeyNotFound)
			},
			assertion: func(t *testing.T, _ AuthenticateOutput, err error) {
				require.ErrorIs(t, err, domainapikey.ErrInvalidAPIKey)
			},
		},
		{
			name: "revoked api key",
			setup: func(_ *UserRepositoryMock, apiKeyRepository *APIKeyRepositoryMock) {
				revoked := validAPIKey
				revokedAt := now.Add(-time.Minute)
				revoked.RevokedAt = &revokedAt
				apiKeyRepository.EXPECT().GetAPIKeyByTokenHash(mock.Anything, domainapikey.APIKey{TokenHash: tokenHash}).Return(revoked, nil)
			},
			assertion: func(t *testing.T, _ AuthenticateOutput, err error) {
				require.ErrorIs(t, err, domainapikey.ErrInvalidAPIKey)
			},
		},
		{
			name: "user lookup failure",
			setup: func(userRepository *UserRepositoryMock, apiKeyRepository *APIKeyRepositoryMock) {
				apiKeyRepository.EXPECT().GetAPIKeyByTokenHash(mock.Anything, domainapikey.APIKey{TokenHash: tokenHash}).Return(validAPIKey, nil)
				userRepository.EXPECT().GetUserByID(mock.Anything, domainuser.User{ID: userID}).Return(domainuser.User{}, domainuser.ErrUserNotFound)
			},
			assertion: func(t *testing.T, _ AuthenticateOutput, err error) {
				require.ErrorIs(t, err, domainapikey.ErrInvalidAPIKey)
			},
		},
		{
			name: "success records the key's last use",
			setup: func(userRepository *UserRepositoryMock, apiKeyRepository *APIKeyRepositoryMock) {
				apiKeyRepository.EXPECT().GetAPIKeyByTokenHash(mock.Anything, domainapikey.APIKey{TokenHash: tokenHash}).Return(validAPIKey, nil)
				userRepository.EXPECT().GetUserByID(mock.Anything, domainuser.User{ID: userID}).Return(validUser, nil)
				apiKeyRepository.EXPECT().TouchAPIKeyLastUsed(mock.Anything, mock.MatchedBy(func(input domainapikey.APIKey) bool {
					return input.ID == validAPIKey.ID && input.LastUsedAt != nil && input.LastUsedAt.Equal(now)
				})).Return(nil)
			},
			assertion: func(t *testing.T, out AuthenticateOutput, err error) {
				require.NoError(t, err)
				require.Empty(t, cmp.Diff(AuthenticateOutput{
					User:   validUser,
					APIKey: validAPIKey,
				}, out))
			},
		},
		{
			name: "a key used within the last minute is not written again",
			setup: func(userRepository *UserRepositoryMock, apiKeyRepository *APIKeyRepositoryMock) {
				recentlyUsed := validAPIKey
				usedAt := now.Add(-30 * time.Second)
				recentlyUsed.LastUsedAt = &usedAt
				apiKeyRepository.EXPECT().GetAPIKeyByTokenHash(mock.Anything, domainapikey.APIKey{TokenHash: tokenHash}).Return(recentlyUsed, nil)
				userRepository.EXPECT().GetUserByID(mock.Anything, domainuser.User{ID: userID}).Return(validUser, nil)
			},
			assertion: func(t *testing.T, _ AuthenticateOutput, err error) {
				require.NoError(t, err)
			},
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			userRepository := NewUserRepositoryMock(t)
			apiKeyRepository := NewAPIKeyRepositoryMock(t)
			if tt.setup != nil {
				tt.setup(userRepository, apiKeyRepository)
			}

			service := &AuthServiceImpl{
				userRepository:   userRepository,
				apiKeyRepository: apiKeyRepository,
				now:              func() time.Time { return now },
			}

			out, err := service.Authenticate(ctx, AuthenticateInput{APIKey: rawAPIKey})
			tt.assertion(t, out, err)
		})
	}
}

func TestAuthServiceImpl_AuthenticateSession(t *testing.T) {
	t.Parallel()

	ctx := context.Background()
	now := time.Date(2026, 3, 28, 23, 0, 0, 0, time.UTC)
	sessionToken := "plain-token"
	tokenHash := hashToken(sessionToken)
	userID := uuid.MustParse("0195df03-b401-7000-8000-000000000012")
	validSession := domainsession.Session{ID: uuid.MustParse("0195df03-b401-7000-8000-000000000013"), UserID: userID, TokenHash: tokenHash, CreatedAt: now, ExpiresAt: now.Add(time.Hour)}
	validUser := domainuser.User{ID: userID, Email: "billy@example.com", HasIdentity: true}

	userRepository := NewUserRepositoryMock(t)
	sessionRepository := NewSessionRepositoryMock(t)
	sessionRepository.EXPECT().GetSessionByTokenHash(mock.Anything, domainsession.Session{TokenHash: tokenHash}).Return(validSession, nil)
	userRepository.EXPECT().GetUserByID(mock.Anything, domainuser.User{ID: userID}).Return(validUser, nil)

	service := &AuthServiceImpl{
		userRepository:    userRepository,
		sessionRepository: sessionRepository,
		now:               func() time.Time { return now },
	}

	out, err := service.AuthenticateSession(ctx, AuthenticateSessionInput{SessionToken: sessionToken})
	require.NoError(t, err)
	require.Empty(t, cmp.Diff(AuthenticateOutput{User: validUser, Session: validSession}, out))
}

func TestAuthServiceImpl_APIKeyLifecycle(t *testing.T) {
	t.Parallel()

	ctx := context.Background()
	now := time.Date(2026, 3, 28, 23, 0, 0, 0, time.UTC)
	userID := uuid.MustParse("0195df03-b401-7000-8000-000000000014")
	apiKeyID := uuid.MustParse("0195df03-b401-7000-8000-000000000015")

	t.Run("create list update and revoke", func(t *testing.T) {
		t.Parallel()

		apiKeyRepository := NewAPIKeyRepositoryMock(t)
		apiKeyRepository.EXPECT().CreateAPIKey(mock.Anything, mock.MatchedBy(func(input domainapikey.APIKey) bool {
			return input.UserID == userID && input.Name == "Claude Code" && input.TokenHash != "" && input.Prefix != "" && input.CreatedAt.Equal(now)
		})).RunAndReturn(func(_ context.Context, input domainapikey.APIKey) (domainapikey.APIKey, error) {
			input.ID = apiKeyID
			return input, nil
		})
		apiKeyRepository.EXPECT().ListActiveAPIKeysByUser(mock.Anything, domainapikey.APIKey{UserID: userID}).Return([]domainapikey.APIKey{
			{ID: apiKeyID, UserID: userID, Name: "Claude Code", Prefix: "cik_prefix12", CreatedAt: now},
		}, nil)
		apiKeyRepository.EXPECT().UpdateAPIKeyName(mock.Anything, mock.MatchedBy(func(input domainapikey.APIKey) bool {
			return input.ID == apiKeyID && input.UserID == userID && input.Name == "Claude Desktop"
		})).Return(domainapikey.APIKey{ID: apiKeyID, UserID: userID, Name: "Claude Desktop", Prefix: "cik_prefix12", CreatedAt: now}, nil)
		apiKeyRepository.EXPECT().RevokeAPIKey(mock.Anything, mock.MatchedBy(func(input domainapikey.APIKey) bool {
			return input.ID == apiKeyID && input.UserID == userID && input.RevokedAt != nil && input.RevokedAt.Equal(now)
		})).Return(domainapikey.APIKey{ID: apiKeyID, UserID: userID, Name: "Claude Code", RevokedAt: func() *time.Time { v := now; return &v }()}, nil)

		service := &AuthServiceImpl{
			apiKeyRepository: apiKeyRepository,
			now:              func() time.Time { return now },
		}

		createOut, err := service.CreateAPIKey(ctx, CreateAPIKeyInput{UserID: userID, Name: " Claude Code "})
		require.NoError(t, err)
		assert.NotEmpty(t, createOut.RawAPIKey)
		require.Empty(t, cmp.Diff(CreateAPIKeyOutput{
			APIKey:    domainapikey.APIKey{ID: apiKeyID, UserID: userID, Name: "Claude Code", TokenHash: createOut.APIKey.TokenHash, Prefix: createOut.RawAPIKey[:12], CreatedAt: now},
			RawAPIKey: createOut.RawAPIKey,
		}, createOut))

		listOut, err := service.ListAPIKeys(ctx, ListAPIKeysInput{UserID: userID})
		require.NoError(t, err)
		require.Empty(t, cmp.Diff(ListAPIKeysOutput{APIKeys: []domainapikey.APIKey{
			{ID: apiKeyID, UserID: userID, Name: "Claude Code", Prefix: "cik_prefix12", CreatedAt: now},
		}}, listOut))

		updateOut, err := service.UpdateAPIKeyName(ctx, UpdateAPIKeyNameInput{UserID: userID, APIKeyID: apiKeyID, Name: " Claude Desktop "})
		require.NoError(t, err)
		require.Empty(t, cmp.Diff(UpdateAPIKeyNameOutput{
			APIKey: domainapikey.APIKey{ID: apiKeyID, UserID: userID, Name: "Claude Desktop", Prefix: "cik_prefix12", CreatedAt: now},
		}, updateOut))

		revokeOut, err := service.RevokeAPIKey(ctx, RevokeAPIKeyInput{UserID: userID, APIKeyID: apiKeyID})
		require.NoError(t, err)
		require.NotNil(t, revokeOut.APIKey.RevokedAt)
	})

	t.Run("invalid api key name", func(t *testing.T) {
		t.Parallel()

		service := &AuthServiceImpl{}
		_, err := service.CreateAPIKey(ctx, CreateAPIKeyInput{UserID: userID, Name: "   "})
		require.ErrorIs(t, err, domainapikey.ErrInvalidAPIKeyName)

		_, err = service.UpdateAPIKeyName(ctx, UpdateAPIKeyNameInput{UserID: userID, APIKeyID: apiKeyID, Name: "   "})
		require.ErrorIs(t, err, domainapikey.ErrInvalidAPIKeyName)
	})
}
