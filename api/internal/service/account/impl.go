package account

import (
	"context"
	"fmt"
	"log/slog"
	"time"

	"github.com/google/uuid"
	domainaccount "github.com/pl3lee/chipin/api/internal/domain/account"
	domainavatar "github.com/pl3lee/chipin/api/internal/domain/avatar"
)

type AccountServiceImpl struct {
	accountRepository        AccountRepository
	sessionRepository        SessionRepository
	receipts                 ReceiptStore
	avatars                  AvatarStore
	appleTokenRevoker        AppleTokenRevoker
	revocationRetryPeriod    time.Duration
	revocationRequestTimeout time.Duration
	now                      func() time.Time
}

func NewAccountService(
	accountRepository AccountRepository,
	sessionRepository SessionRepository,
	receipts ReceiptStore,
	avatars AvatarStore,
	appleTokenRevoker AppleTokenRevoker,
) *AccountServiceImpl {
	return &AccountServiceImpl{
		accountRepository:        accountRepository,
		sessionRepository:        sessionRepository,
		receipts:                 receipts,
		avatars:                  avatars,
		appleTokenRevoker:        appleTokenRevoker,
		revocationRetryPeriod:    appleRevocationRetryInterval,
		revocationRequestTimeout: appleRevocationRequestTimeout,
		now:                      func() time.Time { return time.Now().UTC() },
	}
}

// DeleteAccount deletes the person's account. Shared records stay so other
// people's balances do not move; the person becomes a deleted person.
func (s *AccountServiceImpl) DeleteAccount(ctx context.Context, input DeleteAccountInput) (DeleteAccountOutput, error) {
	result, err := s.accountRepository.DeleteAccount(ctx, domainaccount.DeleteInput{
		UserID:    input.UserID,
		DeletedAt: s.now(),
	})
	if err != nil {
		return DeleteAccountOutput{}, fmt.Errorf("delete account: %w", err)
	}

	s.deleteReceipts(ctx, result.ReceiptPaths)
	s.deleteAvatar(ctx, result.AvatarURL)
	s.revokeSessions(ctx, input.UserID)
	if len(result.AppleTokenRevocations) > 0 {
		revokeCtx, cancel := context.WithTimeout(ctx, s.revocationRequestTimeout)
		s.revokeAppleTokens(revokeCtx, result.AppleTokenRevocations)
		cancel()
	}

	return DeleteAccountOutput{Deleted: result}, nil
}

// Run drains the Apple revocation queue until the context ends. The deletion
// commits without waiting for Apple, so a queued token is retried here.
func (s *AccountServiceImpl) Run(ctx context.Context) {
	ticker := time.NewTicker(s.revocationRetryPeriod)
	defer ticker.Stop()

	for {
		s.revokePendingAppleTokens(ctx)

		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}

func (s *AccountServiceImpl) revokePendingAppleTokens(ctx context.Context) {
	now := s.now()

	stale, err := s.accountRepository.DeleteStaleAppleTokenRevocations(ctx, now.Add(-appleRevocationGiveUpAfter))
	if err != nil {
		slog.WarnContext(ctx, "delete stale apple token revocations failed", "error", err.Error())
	}
	if stale > 0 {
		slog.WarnContext(ctx, "gave up revoking apple refresh tokens", "count", stale)
	}

	revocations, err := s.accountRepository.ListPendingAppleTokenRevocations(ctx)
	if err != nil {
		slog.WarnContext(ctx, "list pending apple token revocations failed", "error", err.Error())
		return
	}

	s.revokeAppleTokens(ctx, revocations)
}

func (s *AccountServiceImpl) revokeAppleTokens(ctx context.Context, revocations []domainaccount.AppleTokenRevocation) {
	if s.appleTokenRevoker == nil {
		return
	}

	for _, revocation := range revocations {
		if err := s.appleTokenRevoker.RevokeRefreshToken(ctx, revocation.ClientID, revocation.RefreshToken); err != nil {
			slog.WarnContext(ctx, "revoke apple refresh token failed", "apple_token_revocation_id", revocation.ID.String(), "error", err.Error())
			if recordErr := s.accountRepository.RecordAppleTokenRevocationFailure(ctx, revocation.ID, s.now()); recordErr != nil {
				slog.WarnContext(ctx, "record apple token revocation failure failed", "apple_token_revocation_id", revocation.ID.String(), "error", recordErr.Error())
			}
			continue
		}

		if err := s.accountRepository.DeleteAppleTokenRevocation(ctx, revocation.ID); err != nil {
			slog.WarnContext(ctx, "delete completed apple token revocation failed", "apple_token_revocation_id", revocation.ID.String(), "error", err.Error())
		}
	}
}

func (s *AccountServiceImpl) deleteReceipts(ctx context.Context, paths []string) {
	for _, path := range paths {
		if err := s.receipts.Delete(ctx, path); err != nil {
			slog.WarnContext(ctx, "delete receipt of a deleted account failed", "path", path, "error", err.Error())
		}
	}
}

func (s *AccountServiceImpl) deleteAvatar(ctx context.Context, avatarURL string) {
	id, ok := domainavatar.ParseLocalURL(avatarURL)
	if !ok {
		return
	}
	if err := s.avatars.Delete(ctx, id); err != nil {
		slog.WarnContext(ctx, "delete avatar of a deleted account failed", "avatar_url", avatarURL, "error", err.Error())
	}
}

// revokeSessions is best effort: authentication refuses a session whose person
// is deleted, so a leftover key can no longer be used even if Redis fails here.
func (s *AccountServiceImpl) revokeSessions(ctx context.Context, userID uuid.UUID) {
	if err := s.sessionRepository.RevokeSessionsForUser(ctx, userID); err != nil {
		slog.WarnContext(ctx, "revoke sessions of a deleted account failed", "user_id", userID.String(), "error", err.Error())
	}
}
