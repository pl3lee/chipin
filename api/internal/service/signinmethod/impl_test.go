package signinmethod

import (
	"errors"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"

	domainidentity "github.com/pl3lee/chipin/api/internal/domain/identity"
)

var (
	otherUserID  = uuid.MustParse("0195df03-b401-7000-8000-0000000e0003")
	testUserID   = uuid.MustParse("0195df03-b401-7000-8000-0000000e0001")
	testIntentID = uuid.MustParse("0195df03-b401-7000-8000-0000000e0002")
	testNow      = time.Date(2026, 12, 1, 12, 0, 0, 0, time.UTC)
)

func TestListSignInMethodsReturnsGoogleAndAppleOnly(t *testing.T) {
	t.Parallel()

	identities := NewIdentityRepositoryMock(t)
	identities.EXPECT().ListIdentitiesByUser(mock.Anything, testUserID).Return([]domainidentity.Identity{
		{Provider: domainidentity.ProviderGoogle, Email: "person@example.com"},
		{Provider: domainidentity.ProviderApple, Email: "hidden@privaterelay.appleid.com", IsPrivateEmail: true},
	}, nil)

	service := NewSignInMethodService(identities, NewConnectIntentRepositoryMock(t), NewConnectGrantRepositoryMock(t), nil)

	out, err := service.ListSignInMethods(t.Context(), ListSignInMethodsInput{UserID: testUserID})
	require.NoError(t, err)
	require.Equal(t, []domainidentity.SignInMethod{
		{Provider: domainidentity.ProviderGoogle, Email: "person@example.com"},
		{Provider: domainidentity.ProviderApple, Email: "hidden@privaterelay.appleid.com", IsPrivateEmail: true},
	}, out.Methods)
}

func TestListSignInMethodsRefusesTheReviewPerson(t *testing.T) {
	t.Parallel()

	identities := NewIdentityRepositoryMock(t)
	identities.EXPECT().ListIdentitiesByUser(mock.Anything, testUserID).Return([]domainidentity.Identity{
		{Provider: domainidentity.ProviderReview, Subject: domainidentity.ReviewSubject},
	}, nil)

	service := NewSignInMethodService(identities, NewConnectIntentRepositoryMock(t), NewConnectGrantRepositoryMock(t), nil)

	_, err := service.ListSignInMethods(t.Context(), ListSignInMethodsInput{UserID: testUserID})
	require.ErrorIs(t, err, domainidentity.ErrSignInMethodsNotAvailable)
}

func TestStartEmailConnectRefusesAlreadyConnectedBeforeMail(t *testing.T) {
	identities := NewIdentityRepositoryMock(t)
	identities.EXPECT().ListIdentitiesByUser(mock.Anything, testUserID).Return([]domainidentity.Identity{{Provider: domainidentity.ProviderEmail, Email: "person@example.com"}}, nil)
	service := NewSignInMethodService(identities, NewConnectIntentRepositoryMock(t), NewConnectGrantRepositoryMock(t), nil)
	err := service.StartEmailConnect(t.Context(), EmailConnectInput{UserID: testUserID, Email: "person@example.com"})
	require.ErrorIs(t, err, domainidentity.ErrAlreadyConnected)
}

func TestStartConnectStoresTheIntentForThePerson(t *testing.T) {
	t.Parallel()

	identities := NewIdentityRepositoryMock(t)
	intents := NewConnectIntentRepositoryMock(t)
	identities.EXPECT().ListIdentitiesByUser(mock.Anything, testUserID).Return([]domainidentity.Identity{
		{Provider: domainidentity.ProviderGoogle, Email: "person@example.com"},
	}, nil)
	intents.EXPECT().
		Create(mock.Anything, mock.MatchedBy(func(intent domainidentity.ConnectIntent) bool {
			return intent.UserID == testUserID &&
				intent.Provider == domainidentity.ProviderApple &&
				intent.AppRedirect == "chipin://sign-in" &&
				intent.AppState == "app-state" &&
				intent.ID != uuid.Nil
		}), ConnectIntentTTL).
		Return(nil)

	service := NewSignInMethodService(identities, intents, NewConnectGrantRepositoryMock(t), nil)

	out, err := service.StartConnect(t.Context(), StartConnectInput{
		AppRedirect: "chipin://sign-in",
		AppState:    "app-state",
		Provider:    domainidentity.ProviderApple,
		UserID:      testUserID,
	})
	require.NoError(t, err)
	require.Equal(t, domainidentity.ProviderApple, out.Intent.Provider)
	require.Equal(t, testUserID, out.Intent.UserID)
}

func TestStartConnectRefusesTheReviewProvider(t *testing.T) {
	t.Parallel()

	service := NewSignInMethodService(NewIdentityRepositoryMock(t), NewConnectIntentRepositoryMock(t), NewConnectGrantRepositoryMock(t), nil)

	_, err := service.StartConnect(t.Context(), StartConnectInput{
		Provider: domainidentity.ProviderReview,
		UserID:   testUserID,
	})
	require.ErrorIs(t, err, domainidentity.ErrUnknownSignInMethod)
}

func TestConsumeConnectReturnsTheIntentOfTheCallbackProvider(t *testing.T) {
	t.Parallel()

	intents := NewConnectIntentRepositoryMock(t)
	intents.EXPECT().
		Consume(mock.Anything, testIntentID).
		Return(domainidentity.ConnectIntent{
			AppRedirect: "chipin://sign-in",
			ID:          testIntentID,
			Provider:    domainidentity.ProviderApple,
			UserID:      testUserID,
		}, nil)

	service := NewSignInMethodService(NewIdentityRepositoryMock(t), intents, NewConnectGrantRepositoryMock(t), nil)

	out, err := service.ConsumeConnect(t.Context(), ConsumeConnectInput{
		IntentID: testIntentID,
		Provider: domainidentity.ProviderApple,
	})
	require.NoError(t, err)
	require.Equal(t, testUserID, out.Intent.UserID)
}

func TestConsumeConnectRefusesAnExpiredIntent(t *testing.T) {
	t.Parallel()

	intents := NewConnectIntentRepositoryMock(t)
	intents.EXPECT().Consume(mock.Anything, testIntentID).Return(domainidentity.ConnectIntent{}, domainidentity.ErrConnectIntentNotFound)

	service := NewSignInMethodService(NewIdentityRepositoryMock(t), intents, NewConnectGrantRepositoryMock(t), nil)

	_, err := service.ConsumeConnect(t.Context(), ConsumeConnectInput{
		IntentID: testIntentID,
		Provider: domainidentity.ProviderGoogle,
	})
	require.ErrorIs(t, err, domainidentity.ErrConnectIntentNotFound)
}

func TestConsumeConnectRefusesAnIntentOfAnotherProvider(t *testing.T) {
	t.Parallel()

	intents := NewConnectIntentRepositoryMock(t)
	intents.EXPECT().Consume(mock.Anything, testIntentID).Return(domainidentity.ConnectIntent{
		ID:       testIntentID,
		Provider: domainidentity.ProviderApple,
		UserID:   testUserID,
	}, nil)

	service := NewSignInMethodService(NewIdentityRepositoryMock(t), intents, NewConnectGrantRepositoryMock(t), nil)

	_, err := service.ConsumeConnect(t.Context(), ConsumeConnectInput{
		IntentID: testIntentID,
		Provider: domainidentity.ProviderGoogle,
	})
	require.ErrorIs(t, err, domainidentity.ErrConnectIntentNotFound)
}

func TestConnectAddsTheIdentityToTheIntentPerson(t *testing.T) {
	t.Parallel()

	identities := NewIdentityRepositoryMock(t)
	identities.EXPECT().ListIdentitiesByUser(mock.Anything, testUserID).Return([]domainidentity.Identity{
		{Provider: domainidentity.ProviderGoogle, Email: "person@example.com"},
	}, nil)
	identities.EXPECT().
		AttachIdentity(mock.Anything, mock.MatchedBy(func(input domainidentity.AttachInput) bool {
			return input.Identity.UserID == testUserID &&
				input.Identity.Provider == domainidentity.ProviderApple &&
				input.Identity.Subject == "apple-subject" &&
				input.Identity.RefreshToken == "refresh-token"
		})).
		Return(domainidentity.Identity{
			Provider:       domainidentity.ProviderApple,
			UserID:         testUserID,
			Subject:        "apple-subject",
			Email:          "hidden@privaterelay.appleid.com",
			IsPrivateEmail: true,
		}, nil)

	service := NewSignInMethodService(identities, NewConnectIntentRepositoryMock(t), NewConnectGrantRepositoryMock(t), nil)

	out, err := service.Connect(t.Context(), ConnectInput{
		UserID: testUserID,
		Identity: domainidentity.Identity{
			Provider:     domainidentity.ProviderApple,
			Subject:      "apple-subject",
			RefreshToken: "refresh-token",
		},
	})
	require.NoError(t, err)
	require.Equal(t, domainidentity.SignInMethod{
		Provider:       domainidentity.ProviderApple,
		Email:          "hidden@privaterelay.appleid.com",
		IsPrivateEmail: true,
	}, out.Method)
}

func TestConnectKeepsTheRepositoryRefusals(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name     string
		repoErr  error
		expected error
	}{
		{name: "the identity belongs to another person", repoErr: domainidentity.ErrIdentityInUse, expected: domainidentity.ErrIdentityInUse},
		{name: "the provider is already connected", repoErr: domainidentity.ErrAlreadyConnected, expected: domainidentity.ErrAlreadyConnected},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			identities := NewIdentityRepositoryMock(t)
			identities.EXPECT().ListIdentitiesByUser(mock.Anything, testUserID).Return([]domainidentity.Identity{
				{Provider: domainidentity.ProviderGoogle, Email: "person@example.com"},
			}, nil)
			identities.EXPECT().AttachIdentity(mock.Anything, mock.Anything).Return(domainidentity.Identity{}, tt.repoErr)

			service := NewSignInMethodService(identities, NewConnectIntentRepositoryMock(t), NewConnectGrantRepositoryMock(t), nil)

			_, err := service.Connect(t.Context(), ConnectInput{
				UserID:   testUserID,
				Identity: domainidentity.Identity{Provider: domainidentity.ProviderApple, Subject: "apple-subject"},
			})
			require.ErrorIs(t, err, tt.expected)
		})
	}
}

func TestHoldConnectKeepsTheIdentityForTheIntentPerson(t *testing.T) {
	t.Parallel()

	grants := NewConnectGrantRepositoryMock(t)
	grants.EXPECT().
		Create(mock.Anything, mock.MatchedBy(func(grant domainidentity.ConnectGrant) bool {
			return grant.UserID == testUserID &&
				grant.Identity.Provider == domainidentity.ProviderApple &&
				grant.Identity.Subject == "apple-subject" &&
				grant.Code != ""
		}), ConnectGrantTTL).
		Return(nil)

	service := NewSignInMethodService(NewIdentityRepositoryMock(t), NewConnectIntentRepositoryMock(t), grants, nil)

	out, err := service.HoldConnect(t.Context(), HoldConnectInput{
		Intent: domainidentity.ConnectIntent{ID: testIntentID, Provider: domainidentity.ProviderApple, UserID: testUserID},
		Identity: domainidentity.Identity{
			Provider: domainidentity.ProviderApple,
			Subject:  "apple-subject",
		},
	})
	require.NoError(t, err)
	require.NotEmpty(t, out.Code)
}

func TestFinishConnectAddsTheIdentityToItsOwnPerson(t *testing.T) {
	t.Parallel()

	grants := NewConnectGrantRepositoryMock(t)
	grants.EXPECT().Consume(mock.Anything, "connect-code").Return(domainidentity.ConnectGrant{
		Code:   "connect-code",
		UserID: testUserID,
		Identity: domainidentity.Identity{
			Provider: domainidentity.ProviderApple,
			Subject:  "apple-subject",
		},
	}, nil)
	identities := NewIdentityRepositoryMock(t)
	identities.EXPECT().ListIdentitiesByUser(mock.Anything, testUserID).Return([]domainidentity.Identity{
		{Provider: domainidentity.ProviderGoogle, Email: "person@example.com"},
	}, nil)
	identities.EXPECT().
		AttachIdentity(mock.Anything, mock.MatchedBy(func(input domainidentity.AttachInput) bool {
			return input.Identity.UserID == testUserID && input.Identity.Subject == "apple-subject"
		})).
		Return(domainidentity.Identity{Provider: domainidentity.ProviderApple, Subject: "apple-subject", Email: "apple@example.com"}, nil)

	service := NewSignInMethodService(identities, NewConnectIntentRepositoryMock(t), grants, nil)

	out, err := service.FinishConnect(t.Context(), FinishConnectInput{Code: "connect-code", UserID: testUserID})
	require.NoError(t, err)
	require.Equal(t, domainidentity.ProviderApple, out.Method.Provider)
}

func TestFinishConnectSpendsTheCodeOfAnotherPerson(t *testing.T) {
	t.Parallel()

	grants := NewConnectGrantRepositoryMock(t)
	grants.EXPECT().Consume(mock.Anything, "connect-code").Return(domainidentity.ConnectGrant{
		Code:     "connect-code",
		UserID:   testUserID,
		Identity: domainidentity.Identity{Provider: domainidentity.ProviderApple, Subject: "apple-subject"},
	}, nil)
	identities := NewIdentityRepositoryMock(t)
	identities.EXPECT().ListIdentitiesByUser(mock.Anything, otherUserID).Return([]domainidentity.Identity{
		{Provider: domainidentity.ProviderGoogle, Email: "other@example.com"},
	}, nil)

	service := NewSignInMethodService(identities, NewConnectIntentRepositoryMock(t), grants, nil)

	_, err := service.FinishConnect(t.Context(), FinishConnectInput{Code: "connect-code", UserID: otherUserID})
	require.ErrorIs(t, err, domainidentity.ErrConnectNotYours)
}

func TestFinishConnectRefusesAnExpiredCode(t *testing.T) {
	t.Parallel()

	grants := NewConnectGrantRepositoryMock(t)
	grants.EXPECT().Consume(mock.Anything, "connect-code").Return(domainidentity.ConnectGrant{}, domainidentity.ErrConnectGrantNotFound)
	identities := NewIdentityRepositoryMock(t)
	identities.EXPECT().ListIdentitiesByUser(mock.Anything, testUserID).Return([]domainidentity.Identity{
		{Provider: domainidentity.ProviderGoogle, Email: "person@example.com"},
	}, nil)

	service := NewSignInMethodService(identities, NewConnectIntentRepositoryMock(t), grants, nil)

	_, err := service.FinishConnect(t.Context(), FinishConnectInput{Code: "connect-code", UserID: testUserID})
	require.ErrorIs(t, err, domainidentity.ErrConnectGrantNotFound)
}

func TestDisconnectQueuesTheAppleTokenThroughTheRepository(t *testing.T) {
	t.Parallel()

	identities := NewIdentityRepositoryMock(t)
	identities.EXPECT().ListIdentitiesByUser(mock.Anything, testUserID).Return([]domainidentity.Identity{
		{Provider: domainidentity.ProviderGoogle, Email: "person@example.com"},
		{Provider: domainidentity.ProviderApple, Subject: "apple-subject"},
	}, nil)
	identities.EXPECT().
		DetachIdentity(mock.Anything, domainidentity.DetachInput{
			At:       testNow,
			Provider: domainidentity.ProviderApple,
			UserID:   testUserID,
		}).
		Return(domainidentity.Identity{Provider: domainidentity.ProviderApple, Subject: "apple-subject"}, nil)

	service := NewSignInMethodService(identities, NewConnectIntentRepositoryMock(t), NewConnectGrantRepositoryMock(t), nil)
	service.now = func() time.Time { return testNow }

	out, err := service.Disconnect(t.Context(), DisconnectInput{Provider: domainidentity.ProviderApple, UserID: testUserID})
	require.NoError(t, err)
	require.Equal(t, domainidentity.ProviderApple, out.Method.Provider)
}

func TestDisconnectKeepsTheLastMethodRefusal(t *testing.T) {
	t.Parallel()

	identities := NewIdentityRepositoryMock(t)
	identities.EXPECT().ListIdentitiesByUser(mock.Anything, testUserID).Return([]domainidentity.Identity{
		{Provider: domainidentity.ProviderGoogle, Email: "person@example.com"},
	}, nil)
	identities.EXPECT().DetachIdentity(mock.Anything, mock.Anything).Return(domainidentity.Identity{}, domainidentity.ErrLastSignInMethod)

	service := NewSignInMethodService(identities, NewConnectIntentRepositoryMock(t), NewConnectGrantRepositoryMock(t), nil)

	_, err := service.Disconnect(t.Context(), DisconnectInput{Provider: domainidentity.ProviderGoogle, UserID: testUserID})
	require.True(t, errors.Is(err, domainidentity.ErrLastSignInMethod))
}
