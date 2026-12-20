package account

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/google/uuid"
	domainaccount "github.com/pl3lee/chipin/api/internal/domain/account"
	domainavatar "github.com/pl3lee/chipin/api/internal/domain/avatar"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"
)

func TestDeleteAccountRevokesQueuedAppleTokensAfterCommit(t *testing.T) {
	t.Parallel()

	userID := uuid.MustParse("0195df03-b401-7000-8000-00000000d001")
	revocationID := uuid.MustParse("0195df03-b401-7000-8000-00000000d002")
	now := time.Date(2026, 11, 30, 12, 0, 0, 0, time.UTC)

	accountRepository := NewAccountRepositoryMock(t)
	sessionRepository := NewSessionRepositoryMock(t)
	revoker := NewAppleTokenRevokerMock(t)
	accountRepository.EXPECT().
		DeleteAccount(mock.Anything, domainaccount.DeleteInput{UserID: userID, DeletedAt: now}).
		Return(domainaccount.DeleteResult{
			AppleTokenRevocations: []domainaccount.AppleTokenRevocation{
				{ID: revocationID, UserID: userID, ClientID: "app.chipin.web", RefreshToken: "refresh-token"},
			},
		}, nil)
	sessionRepository.EXPECT().RevokeSessionsForUser(mock.Anything, userID).Return(nil)
	// Apple accepts the token, so the queue row goes away.
	revoker.EXPECT().RevokeRefreshToken(mock.Anything, "app.chipin.web", "refresh-token").Return(nil).Once()
	accountRepository.EXPECT().DeleteAppleTokenRevocation(mock.Anything, revocationID).Return(nil).Once()

	service := NewAccountService(accountRepository, sessionRepository, NewReceiptStoreMock(t), NewAvatarStoreMock(t), revoker)
	service.now = func() time.Time { return now }

	out, err := service.DeleteAccount(t.Context(), DeleteAccountInput{UserID: userID})
	require.NoError(t, err)
	require.Len(t, out.Deleted.AppleTokenRevocations, 1)
}

func TestDeleteAccountKeepsTheQueueWhenAppleIsDown(t *testing.T) {
	t.Parallel()

	userID := uuid.MustParse("0195df03-b401-7000-8000-00000000d003")
	revocationID := uuid.MustParse("0195df03-b401-7000-8000-00000000d004")
	now := time.Date(2026, 11, 30, 12, 0, 0, 0, time.UTC)

	accountRepository := NewAccountRepositoryMock(t)
	sessionRepository := NewSessionRepositoryMock(t)
	revoker := NewAppleTokenRevokerMock(t)
	accountRepository.EXPECT().
		DeleteAccount(mock.Anything, mock.Anything).
		Return(domainaccount.DeleteResult{
			AppleTokenRevocations: []domainaccount.AppleTokenRevocation{
				{ID: revocationID, UserID: userID, ClientID: "app.chipin.web", RefreshToken: "refresh-token"},
			},
		}, nil)
	sessionRepository.EXPECT().RevokeSessionsForUser(mock.Anything, userID).Return(nil)
	revoker.EXPECT().RevokeRefreshToken(mock.Anything, "app.chipin.web", "refresh-token").Return(errors.New("apple is down")).Once()
	// The failure is recorded so the worker knows it tried; the row stays.
	accountRepository.EXPECT().RecordAppleTokenRevocationFailure(mock.Anything, revocationID, now).Return(nil).Once()

	service := NewAccountService(accountRepository, sessionRepository, NewReceiptStoreMock(t), NewAvatarStoreMock(t), revoker)
	service.now = func() time.Time { return now }

	_, err := service.DeleteAccount(t.Context(), DeleteAccountInput{UserID: userID})
	require.NoError(t, err)
}

func TestRevokePendingAppleTokensRetriesTheQueue(t *testing.T) {
	t.Parallel()

	revocationID := uuid.MustParse("0195df03-b401-7000-8000-00000000d005")
	now := time.Date(2026, 11, 30, 12, 0, 0, 0, time.UTC)

	accountRepository := NewAccountRepositoryMock(t)
	revoker := NewAppleTokenRevokerMock(t)
	accountRepository.EXPECT().DeleteStaleAppleTokenRevocations(mock.Anything, now.Add(-appleRevocationGiveUpAfter)).Return(int64(0), nil)
	accountRepository.EXPECT().ListPendingAppleTokenRevocations(mock.Anything).Return([]domainaccount.AppleTokenRevocation{
		{ID: revocationID, ClientID: "app.chipin.mobile", RefreshToken: "mobile-refresh-token"},
	}, nil)
	revoker.EXPECT().RevokeRefreshToken(mock.Anything, "app.chipin.mobile", "mobile-refresh-token").Return(nil).Once()
	accountRepository.EXPECT().DeleteAppleTokenRevocation(mock.Anything, revocationID).Return(nil).Once()

	service := NewAccountService(accountRepository, NewSessionRepositoryMock(t), NewReceiptStoreMock(t), NewAvatarStoreMock(t), revoker)
	service.now = func() time.Time { return now }

	service.revokePendingAppleTokens(t.Context())
}

func TestRevokePendingAppleTokensGivesUpAfterTheBound(t *testing.T) {
	t.Parallel()

	now := time.Date(2026, 11, 30, 12, 0, 0, 0, time.UTC)

	accountRepository := NewAccountRepositoryMock(t)
	accountRepository.EXPECT().DeleteStaleAppleTokenRevocations(mock.Anything, now.Add(-appleRevocationGiveUpAfter)).Return(int64(2), nil)
	accountRepository.EXPECT().ListPendingAppleTokenRevocations(mock.Anything).Return(nil, nil)

	service := NewAccountService(accountRepository, NewSessionRepositoryMock(t), NewReceiptStoreMock(t), NewAvatarStoreMock(t), NewAppleTokenRevokerMock(t))
	service.now = func() time.Time { return now }

	service.revokePendingAppleTokens(t.Context())
}

func TestRunDrainsTheQueueUntilTheContextEnds(t *testing.T) {
	t.Parallel()

	accountRepository := NewAccountRepositoryMock(t)
	accountRepository.EXPECT().DeleteStaleAppleTokenRevocations(mock.Anything, mock.Anything).Return(int64(0), nil).Once()
	accountRepository.EXPECT().ListPendingAppleTokenRevocations(mock.Anything).Return(nil, nil).Once()

	service := NewAccountService(accountRepository, NewSessionRepositoryMock(t), NewReceiptStoreMock(t), NewAvatarStoreMock(t), NewAppleTokenRevokerMock(t))
	service.revocationRetryPeriod = time.Hour

	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	service.Run(ctx)
}

// Apple being slow must not hold the delete request: the rest of the queue is
// left to the background worker.
func TestDeleteAccountBoundsTheAppleWait(t *testing.T) {
	t.Parallel()

	userID := uuid.MustParse("0195df03-b401-7000-8000-00000000d006")
	revocationID := uuid.MustParse("0195df03-b401-7000-8000-00000000d007")

	accountRepository := NewAccountRepositoryMock(t)
	sessionRepository := NewSessionRepositoryMock(t)
	revoker := NewAppleTokenRevokerMock(t)
	accountRepository.EXPECT().
		DeleteAccount(mock.Anything, mock.Anything).
		Return(domainaccount.DeleteResult{
			AppleTokenRevocations: []domainaccount.AppleTokenRevocation{
				{ID: revocationID, ClientID: "app.chipin.web", RefreshToken: "refresh-token"},
			},
		}, nil)
	sessionRepository.EXPECT().RevokeSessionsForUser(mock.Anything, userID).Return(nil)
	revoker.EXPECT().RevokeRefreshToken(mock.Anything, "app.chipin.web", "refresh-token").
		RunAndReturn(func(ctx context.Context, _, _ string) error {
			<-ctx.Done()
			return ctx.Err()
		}).Once()
	accountRepository.EXPECT().RecordAppleTokenRevocationFailure(mock.Anything, revocationID, mock.Anything).Return(nil).Once()

	service := NewAccountService(accountRepository, sessionRepository, NewReceiptStoreMock(t), NewAvatarStoreMock(t), revoker)
	service.revocationRequestTimeout = 20 * time.Millisecond

	done := make(chan struct{})
	go func() {
		defer close(done)
		_, _ = service.DeleteAccount(t.Context(), DeleteAccountInput{UserID: userID})
	}()

	select {
	case <-done:
	case <-time.After(2 * time.Second):
		require.FailNow(t, "DeleteAccount waited for Apple")
	}
}

func TestDeleteAccountDeletesTheLocalAvatarAfterCommit(t *testing.T) {
	t.Parallel()

	userID := uuid.MustParse("0195df03-b401-7000-8000-00000000d008")
	avatarID := uuid.MustParse("0195df03-b401-7000-8000-00000000d009")
	now := time.Date(2026, 11, 30, 12, 0, 0, 0, time.UTC)
	accountRepository := NewAccountRepositoryMock(t)
	sessionRepository := NewSessionRepositoryMock(t)
	avatars := NewAvatarStoreMock(t)
	revoker := NewAppleTokenRevokerMock(t)
	accountRepository.EXPECT().
		DeleteAccount(mock.Anything, domainaccount.DeleteInput{UserID: userID, DeletedAt: now}).
		Return(domainaccount.DeleteResult{AvatarURL: domainavatar.LocalURL(avatarID)}, nil)
	sessionRepository.EXPECT().RevokeSessionsForUser(mock.Anything, userID).Return(nil)
	avatars.EXPECT().Delete(mock.Anything, avatarID).Return(nil).Once()

	service := NewAccountService(accountRepository, sessionRepository, NewReceiptStoreMock(t), avatars, revoker)
	service.now = func() time.Time { return now }

	_, err := service.DeleteAccount(t.Context(), DeleteAccountInput{UserID: userID})
	require.NoError(t, err)
}

func TestDeleteAccountLeavesAnExternalAvatarAlone(t *testing.T) {
	t.Parallel()

	userID := uuid.MustParse("0195df03-b401-7000-8000-00000000d00a")
	accountRepository := NewAccountRepositoryMock(t)
	sessionRepository := NewSessionRepositoryMock(t)
	avatars := NewAvatarStoreMock(t)
	revoker := NewAppleTokenRevokerMock(t)
	accountRepository.EXPECT().
		DeleteAccount(mock.Anything, mock.Anything).
		Return(domainaccount.DeleteResult{AvatarURL: "https://images.example.test/provider.png"}, nil)
	sessionRepository.EXPECT().RevokeSessionsForUser(mock.Anything, userID).Return(nil)

	service := NewAccountService(accountRepository, sessionRepository, NewReceiptStoreMock(t), avatars, revoker)

	_, err := service.DeleteAccount(t.Context(), DeleteAccountInput{UserID: userID})
	require.NoError(t, err)
}
