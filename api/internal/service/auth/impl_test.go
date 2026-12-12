package auth

import (
	"context"
	"errors"
	"strings"
	"testing"
	"time"
	"unicode/utf8"

	"github.com/google/go-cmp/cmp"
	"github.com/google/uuid"
	domaingroup "github.com/pl3lee/chipin/api/internal/domain/group"
	domainidentity "github.com/pl3lee/chipin/api/internal/domain/identity"
	domainoauth "github.com/pl3lee/chipin/api/internal/domain/oauth"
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

func TestAuthServiceImpl_LoginWithGoogleLongNameIsClamped(t *testing.T) {
	t.Parallel()

	ctx := context.Background()
	now := time.Date(2026, 3, 28, 23, 0, 0, 0, time.UTC)
	wantName := strings.Repeat("é", maxNameLength)

	signInRepository := NewSignInIdentityRepositoryMock(t)
	sessionRepository := NewSessionRepositoryMock(t)
	signInRepository.EXPECT().ResolveSignIn(mock.Anything, mock.MatchedBy(func(input domainidentity.ResolveInput) bool {
		return input.NewUser.Name == wantName && utf8.RuneCountInString(input.NewUser.Name) == maxNameLength
	})).Return(domainidentity.Resolved{User: domainuser.User{ID: uuid.MustParse("0195df03-b401-7000-8000-000000000006"), HasIdentity: true}}, nil)
	sessionRepository.EXPECT().CreateSession(mock.Anything, mock.Anything).RunAndReturn(func(_ context.Context, input domainsession.Session) (domainsession.Session, error) {
		return input, nil
	})

	service := &AuthServiceImpl{
		signInRepository:  signInRepository,
		sessionRepository: sessionRepository,
		sessionTTL:        24 * time.Hour,
		now:               func() time.Time { return now },
	}

	out, err := service.LoginWithGoogle(ctx, LoginWithGoogleInput{
		GoogleSubject: "google-sub",
		Email:         "long@example.com",
		EmailVerified: true,
		Name:          strings.Repeat("é", 100),
	})
	require.NoError(t, err)
	require.Equal(t, uuid.MustParse("0195df03-b401-7000-8000-000000000006"), out.User.ID)
}

func TestNewPersonName(t *testing.T) {
	t.Parallel()

	tests := []struct {
		label string
		name  string
		email string
		want  string
	}{
		{label: "provided name", name: "Ada Lovelace", email: "ada@example.com", want: "Ada Lovelace"},
		{label: "provided name is trimmed", name: "  Ada Lovelace  ", email: "ada@example.com", want: "Ada Lovelace"},
		{label: "empty name uses the email local part", name: "", email: "ada@example.com", want: "ada"},
		{label: "blank name uses the email local part", name: "   ", email: "ada@example.com", want: "ada"},
		{label: "no name and no email falls back", name: "", email: "", want: fallbackName},
		{label: "empty local part falls back", name: "", email: "@example.com", want: fallbackName},
		{label: "email without an at sign falls back", name: "", email: "ada", want: fallbackName},
		{label: "long name is clamped", name: strings.Repeat("é", 100), email: "ada@example.com", want: strings.Repeat("é", maxNameLength)},
		{label: "long local part is clamped", name: "", email: strings.Repeat("a", 100) + "@example.com", want: strings.Repeat("a", maxNameLength)},
	}

	for _, tt := range tests {
		t.Run(tt.label, func(t *testing.T) {
			t.Parallel()
			assert.Equal(t, tt.want, newPersonName(tt.name, tt.email))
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
	signInRepository.EXPECT().ResolveSignIn(mock.Anything, mock.MatchedBy(func(input domainidentity.ResolveInput) bool {
		return input.Identity.Provider == domainidentity.ProviderGoogle &&
			input.Identity.Subject == "test:e2e@example.com" &&
			input.Identity.Email == "e2e@example.com" &&
			input.Identity.EmailVerified &&
			input.Identity.EmailAuthoritative &&
			input.NewUser.ID != uuid.Nil &&
			input.NewUser.Name == "E2E User" &&
			input.NewUser.DefaultCurrency == "USD" &&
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
			// The strict user repository has no expectation: an existing person
			// is never written to.
			signInRepository.EXPECT().ResolveSignIn(mock.Anything, mock.Anything).Return(domainidentity.Resolved{User: testCase.person}, nil)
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
			name:  "rejects a currency that is not a three-letter code",
			input: UpdateMeInput{UserID: userID, DefaultCurrency: stringPtr("dollars")},
			assertion: func(t *testing.T, _ UpdateMeOutput, err error) {
				require.ErrorIs(t, err, domainuser.ErrInvalidCurrency)
			},
		},
		{
			name:  "normalizes a lowercase currency",
			input: UpdateMeInput{UserID: userID, DefaultCurrency: stringPtr("usd")},
			setup: func(userRepository *UserRepositoryMock) {
				userRepository.EXPECT().UpdateUser(mock.Anything, domainuser.User{ID: userID, DefaultCurrency: "USD", UpdatedAt: now}).Return(domainuser.User{
					ID: userID, DefaultCurrency: "USD", UpdatedAt: now,
				}, nil)
			},
			assertion: func(t *testing.T, out UpdateMeOutput, err error) {
				require.NoError(t, err)
				require.Empty(t, cmp.Diff(UpdateMeOutput{
					User: domainuser.User{ID: userID, DefaultCurrency: "USD", UpdatedAt: now},
				}, out))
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
			name:  "accepts an 80-rune multibyte name",
			input: UpdateMeInput{UserID: userID, Name: stringPtr(strings.Repeat("漢", maxNameLength))},
			setup: func(userRepository *UserRepositoryMock) {
				userRepository.EXPECT().UpdateUser(mock.Anything, domainuser.User{ID: userID, Name: strings.Repeat("漢", maxNameLength), UpdatedAt: now}).Return(domainuser.User{
					ID: userID, Name: strings.Repeat("漢", maxNameLength), DefaultCurrency: "USD", UpdatedAt: now,
				}, nil)
			},
			assertion: func(t *testing.T, out UpdateMeOutput, err error) {
				require.NoError(t, err)
				require.Equal(t, strings.Repeat("漢", maxNameLength), out.User.Name)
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

func TestAuthServiceImpl_AuthenticateAccessToken(t *testing.T) {
	t.Parallel()

	ctx := context.Background()
	now := time.Date(2026, 3, 28, 23, 0, 0, 0, time.UTC)
	rawToken := domainoauth.AccessTokenPrefix + "plain-access-token"
	tokenHash := hashToken(rawToken)
	userID := uuid.MustParse("0195df03-b401-7000-8000-000000000010")
	grantID := uuid.MustParse("0195df03-b401-7000-8000-000000000011")
	validToken := domainoauth.AccessToken{
		ID:        uuid.MustParse("0195df03-b401-7000-8000-000000000012"),
		GrantID:   grantID,
		TokenHash: tokenHash,
		CreatedAt: now,
		ExpiresAt: now.Add(time.Hour),
	}
	validGrant := domainoauth.Grant{
		ID:        grantID,
		UserID:    userID,
		ClientID:  "cic_client",
		Scopes:    domainoauth.AllScopes(),
		CreatedAt: now,
	}
	validUser := domainuser.User{ID: userID, Email: "agent@example.com", HasIdentity: true}
	revokedAt := now
	lastUsedAt := now

	tests := []struct {
		name      string
		setup     func(*UserRepositoryMock, *OAuthTokenRepositoryMock)
		assertion func(*testing.T, AuthenticateOutput, error)
	}{
		{
			name: "unknown token",
			setup: func(_ *UserRepositoryMock, oauthRepository *OAuthTokenRepositoryMock) {
				oauthRepository.EXPECT().GetAccessTokenByHash(mock.Anything, tokenHash).Return(domainoauth.AccessToken{}, domainoauth.ErrInvalidToken)
			},
			assertion: func(t *testing.T, _ AuthenticateOutput, err error) {
				require.ErrorIs(t, err, domainoauth.ErrInvalidToken)
			},
		},
		{
			name: "expired token",
			setup: func(_ *UserRepositoryMock, oauthRepository *OAuthTokenRepositoryMock) {
				expired := validToken
				expired.ExpiresAt = now.Add(-time.Minute)
				oauthRepository.EXPECT().GetAccessTokenByHash(mock.Anything, tokenHash).Return(expired, nil)
			},
			assertion: func(t *testing.T, _ AuthenticateOutput, err error) {
				require.ErrorIs(t, err, domainoauth.ErrInvalidToken)
			},
		},
		{
			name: "revoked token",
			setup: func(_ *UserRepositoryMock, oauthRepository *OAuthTokenRepositoryMock) {
				revoked := validToken
				revoked.RevokedAt = &revokedAt
				oauthRepository.EXPECT().GetAccessTokenByHash(mock.Anything, tokenHash).Return(revoked, nil)
			},
			assertion: func(t *testing.T, _ AuthenticateOutput, err error) {
				require.ErrorIs(t, err, domainoauth.ErrInvalidToken)
			},
		},
		{
			name: "revoked grant",
			setup: func(_ *UserRepositoryMock, oauthRepository *OAuthTokenRepositoryMock) {
				revoked := validGrant
				revoked.RevokedAt = &revokedAt
				oauthRepository.EXPECT().GetAccessTokenByHash(mock.Anything, tokenHash).Return(validToken, nil)
				oauthRepository.EXPECT().GetGrant(mock.Anything, grantID).Return(revoked, nil)
			},
			assertion: func(t *testing.T, _ AuthenticateOutput, err error) {
				require.ErrorIs(t, err, domainoauth.ErrInvalidToken)
			},
		},
		{
			name: "deleted person",
			setup: func(userRepository *UserRepositoryMock, oauthRepository *OAuthTokenRepositoryMock) {
				oauthRepository.EXPECT().GetAccessTokenByHash(mock.Anything, tokenHash).Return(validToken, nil)
				oauthRepository.EXPECT().GetGrant(mock.Anything, grantID).Return(validGrant, nil)
				userRepository.EXPECT().GetUserByID(mock.Anything, domainuser.User{ID: userID}).Return(domainuser.User{ID: userID, DeletedAt: now}, nil)
			},
			assertion: func(t *testing.T, _ AuthenticateOutput, err error) {
				require.ErrorIs(t, err, domainoauth.ErrInvalidToken)
			},
		},
		{
			name: "records the use of the connection",
			setup: func(userRepository *UserRepositoryMock, oauthRepository *OAuthTokenRepositoryMock) {
				oauthRepository.EXPECT().GetAccessTokenByHash(mock.Anything, tokenHash).Return(validToken, nil)
				oauthRepository.EXPECT().GetGrant(mock.Anything, grantID).Return(validGrant, nil)
				userRepository.EXPECT().GetUserByID(mock.Anything, domainuser.User{ID: userID}).Return(validUser, nil)
				oauthRepository.EXPECT().TouchGrantLastUsed(mock.Anything, mock.MatchedBy(func(input domainoauth.Grant) bool {
					return input.ID == grantID && input.LastUsedAt != nil && input.LastUsedAt.Equal(now)
				})).Return(nil)
			},
			assertion: func(t *testing.T, out AuthenticateOutput, err error) {
				require.NoError(t, err)
				require.Empty(t, cmp.Diff(AuthenticateOutput{User: validUser, Grant: validGrant}, out))
			},
		},
		{
			name: "a connection used a moment ago is not written again",
			setup: func(userRepository *UserRepositoryMock, oauthRepository *OAuthTokenRepositoryMock) {
				recentlyUsed := validGrant
				recentlyUsed.LastUsedAt = &lastUsedAt
				oauthRepository.EXPECT().GetAccessTokenByHash(mock.Anything, tokenHash).Return(validToken, nil)
				oauthRepository.EXPECT().GetGrant(mock.Anything, grantID).Return(recentlyUsed, nil)
				userRepository.EXPECT().GetUserByID(mock.Anything, domainuser.User{ID: userID}).Return(validUser, nil)
			},
			assertion: func(t *testing.T, out AuthenticateOutput, err error) {
				require.NoError(t, err)
				require.Equal(t, grantID, out.Grant.ID)
			},
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			userRepository := NewUserRepositoryMock(t)
			oauthRepository := NewOAuthTokenRepositoryMock(t)
			tt.setup(userRepository, oauthRepository)

			service := &AuthServiceImpl{
				userRepository:  userRepository,
				oauthRepository: oauthRepository,
				now:             func() time.Time { return now },
			}

			out, err := service.Authenticate(ctx, AuthenticateInput{AccessToken: rawToken})
			tt.assertion(t, out, err)
		})
	}
}

func TestAuthServiceImpl_AuthenticateSessionToken(t *testing.T) {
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

	out, err := service.Authenticate(ctx, AuthenticateInput{SessionToken: sessionToken})
	require.NoError(t, err)
	require.Empty(t, cmp.Diff(AuthenticateOutput{User: validUser, Session: validSession}, out))
}
