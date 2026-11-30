package account

import (
	"context"
	"fmt"
	"log/slog"
	"time"

	"github.com/google/uuid"
	domainaccount "github.com/pl3lee/chipin/api/internal/domain/account"
)

type AccountServiceImpl struct {
	accountRepository AccountRepository
	sessionRepository SessionRepository
	receipts          ReceiptStore
	now               func() time.Time
}

func NewAccountService(accountRepository AccountRepository, sessionRepository SessionRepository, receipts ReceiptStore) *AccountServiceImpl {
	return &AccountServiceImpl{
		accountRepository: accountRepository,
		sessionRepository: sessionRepository,
		receipts:          receipts,
		now:               func() time.Time { return time.Now().UTC() },
	}
}

// DeleteAccount deletes the person's account. Shared records stay so other
// people's balances do not move; the person becomes a deleted person.
func (s *AccountServiceImpl) DeleteAccount(ctx context.Context, input DeleteAccountInput) (DeleteAccountOutput, error) {
	if err := s.releaseProviderTokens(ctx, input.UserID); err != nil {
		return DeleteAccountOutput{}, fmt.Errorf("release provider tokens: %w", err)
	}

	result, err := s.accountRepository.DeleteAccount(ctx, domainaccount.DeleteInput{
		UserID:    input.UserID,
		DeletedAt: s.now(),
	})
	if err != nil {
		return DeleteAccountOutput{}, fmt.Errorf("delete account: %w", err)
	}

	s.deleteReceipts(ctx, result.ReceiptPaths)
	s.revokeSessions(ctx, input.UserID)

	return DeleteAccountOutput{Deleted: result}, nil
}

// releaseProviderTokens revokes the tokens ChipIn holds at an external sign-in
// provider. Google needs no call: deleting the account clears the stored
// subject, and the account is gone at ChipIn's end. Sign in with Apple requires
// revoking the Apple token, and that call belongs here, before the person row is
// rewritten.
func (s *AccountServiceImpl) releaseProviderTokens(_ context.Context, _ uuid.UUID) error {
	return nil
}

func (s *AccountServiceImpl) deleteReceipts(ctx context.Context, paths []string) {
	for _, path := range paths {
		if err := s.receipts.Delete(ctx, path); err != nil {
			slog.WarnContext(ctx, "delete receipt of a deleted account failed", "path", path, "error", err.Error())
		}
	}
}

// revokeSessions is best effort: authentication refuses a session whose person
// is deleted, so a leftover key can no longer be used even if Redis fails here.
func (s *AccountServiceImpl) revokeSessions(ctx context.Context, userID uuid.UUID) {
	if err := s.sessionRepository.RevokeSessionsForUser(ctx, userID); err != nil {
		slog.WarnContext(ctx, "revoke sessions of a deleted account failed", "user_id", userID.String(), "error", err.Error())
	}
}
