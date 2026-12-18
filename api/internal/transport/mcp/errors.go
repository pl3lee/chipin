package mcp

import (
	"context"
	"errors"
	"fmt"

	domainactivity "github.com/pl3lee/chipin/api/internal/domain/activity"
	domainblock "github.com/pl3lee/chipin/api/internal/domain/block"
	domainconversion "github.com/pl3lee/chipin/api/internal/domain/conversion"
	domainexpense "github.com/pl3lee/chipin/api/internal/domain/expense"
	domainfx "github.com/pl3lee/chipin/api/internal/domain/fx"
	domaingroup "github.com/pl3lee/chipin/api/internal/domain/group"
	domainmoney "github.com/pl3lee/chipin/api/internal/domain/money"
	domainperson "github.com/pl3lee/chipin/api/internal/domain/person"
	domainsplit "github.com/pl3lee/chipin/api/internal/domain/split"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	"github.com/pl3lee/chipin/api/internal/errlog"
)

type agentError struct{ error }

func badArgErrorf(format string, args ...any) error {
	return agentError{fmt.Errorf(format, args...)}
}

var errInternalError = errors.New("internal error")

var knownDomainErrors = []error{
	domainblock.ErrPersonBlocked,
	domainactivity.ErrInvalidKind,
	domainactivity.ErrNoRecipients,
	domainactivity.ErrInvalidRecipients,
	domainactivity.ErrExpenseNotFound,
	domainactivity.ErrTooManyReadActivity,
	domainconversion.ErrNothingToConvert,
	domainconversion.ErrInvalidTarget,
	domainconversion.ErrRoundingFailed,
	domainconversion.ErrConversionNotFound,
	domainconversion.ErrConversionDeleted,
	domainconversion.ErrInvalidScope,
	domainconversion.ErrInvalidDate,
	domainexpense.ErrClaimRosterChanged,
	domainexpense.ErrClaimConfirmationUnavailable,
	domainexpense.ErrExpenseNotFound,
	domainexpense.ErrExpenseDeleted,
	domainexpense.ErrCommentNotFound,
	domainexpense.ErrScheduleNotFound,
	domainexpense.ErrExpenseForbidden,
	domainexpense.ErrInvalidKind,
	domainexpense.ErrInvalidDescription,
	domainexpense.ErrInvalidTotal,
	domainexpense.ErrInvalidCurrency,
	domainexpense.ErrInvalidDate,
	domainexpense.ErrInvalidCategory,
	domainexpense.ErrInvalidRepeat,
	domainexpense.ErrInvalidPayers,
	domainexpense.ErrInvalidSplit,
	domainexpense.ErrInvalidItem,
	domainexpense.ErrExpenseItemNotFound,
	domainexpense.ErrUnclaimedRepeat,
	domainexpense.ErrClaimDeletedPerson,
	domainexpense.ErrClaimNotItemized,
	domainexpense.ErrInvalidPerson,
	domainexpense.ErrPersonNotFound,
	domainexpense.ErrGroupNotFound,
	domainexpense.ErrPersonNotInGroup,
	domainexpense.ErrNotInvolved,
	domainexpense.ErrSelfPayment,
	domainexpense.ErrNotPayment,
	domainexpense.ErrPaymentRepeat,
	domainexpense.ErrCommentNotAuthor,
	domainexpense.ErrInvalidComment,
	domainexpense.ErrNotExpense,
	domainexpense.ErrConversionLeg,
	domainexpense.ErrReceiptNotFound,
	domainexpense.ErrReceiptUnsupported,
	domainexpense.ErrReceiptTooLarge,
	domainexpense.ErrReceiptEmpty,
	domainexpense.ErrListCategory,
	domainexpense.ErrListKind,
	domainexpense.ErrListDateRange,
	domainexpense.ErrListCursor,
	domainfx.ErrInvalidBase,
	domainfx.ErrInvalidDate,
	domainfx.ErrRateNotFound,
	domainfx.ErrAmountOutOfRange,
	domaingroup.ErrGroupNotFound,
	domaingroup.ErrMemberNotFound,
	domaingroup.ErrNotMember,
	domaingroup.ErrAlreadyMember,
	domaingroup.ErrInvalidName,
	domaingroup.ErrInvalidKind,
	domaingroup.ErrInvalidCurrency,
	domaingroup.ErrInvalidWeight,
	domaingroup.ErrInvalidMember,
	domaingroup.ErrInviteNotFound,
	domaingroup.ErrClaimNotAllowed,
	domaingroup.ErrClaimAlreadyMember,
	domaingroup.ErrClaimExpenseConflict,
	domaingroup.ErrBalanceNotSettled,
	domainmoney.ErrInvalidCurrency,
	domainmoney.ErrInvalidAmount,
	domainmoney.ErrTooManyDecimals,
	domainmoney.ErrAmountDoesNotFitCurrency,
	domainperson.ErrInvalidName,
	domainperson.ErrInvalidEmail,
	domainperson.ErrCannotFriendSelf,
	domainperson.ErrCannotRemindSelf,
	domainperson.ErrPlaceholderOnly,
	domainperson.ErrEmailInUse,
	domainperson.ErrFriendNotFound,
	domainperson.ErrBalanceNotSettled,
	domainsplit.ErrNoParticipants,
	domainsplit.ErrDuplicateParticipant,
	domainsplit.ErrInvalidMethod,
	domainsplit.ErrInvalidTotal,
	domainsplit.ErrInvalidValue,
	domainsplit.ErrPercentValue,
	domainsplit.ErrPercentTotal,
	domainsplit.ErrShareWeight,
	domainsplit.ErrExactTotal,
	domainsplit.ErrAdjustmentsExceedTotal,
	domainsplit.ErrNegativeShare,
	domainsplit.ErrInvalidExtras,
	domainsplit.ErrItemNoPeople,
	domainsplit.ErrInvalidItemAmount,
	domainsplit.ErrItemTotal,
	domainsplit.ErrNoPayers,
	domainsplit.ErrDuplicatePayer,
	domainsplit.ErrInvalidPayerAmount,
	domainsplit.ErrPayerTotal,
	domainsplit.ErrNoWeights,
	domainsplit.ErrInvalidWeight,
	domainsplit.ErrNegativeWeight,
	domainsplit.ErrZeroWeights,
	domainuser.ErrInvalidGoogleSubject,
	domainuser.ErrInvalidEmail,
	domainuser.ErrInvalidName,
	domainuser.ErrInvalidCurrency,
	domainuser.ErrUserNotFound,
	domainuser.ErrUserAlreadyExists,
	domainuser.ErrPersonDeleted,
	domainuser.ErrSignupClosed,
	domainuser.ErrInvalidSignupMode,
	domainuser.ErrInvalidSignupAllowed,
}

func agentFacing(err error) bool {
	var target agentError
	if errors.As(err, &target) {
		return true
	}
	for _, sentinel := range knownDomainErrors {
		if errors.Is(err, sentinel) {
			return true
		}
	}
	var listLimit *domainexpense.ListLimitError

	return errors.As(err, &listLimit)
}

const ratesUnavailableMessage = "Exchange rates are unavailable right now. Try again later."

var sanitizedDomainErrors = []error{
	domainconversion.ErrRatesUnavailable,
	domainfx.ErrRatesUnavailable,
	domainfx.ErrInvalidRate,
}

func sanitizedMessage(err error) (string, bool) {
	for _, sentinel := range sanitizedDomainErrors {
		if errors.Is(err, sentinel) {
			return ratesUnavailableMessage, true
		}
	}

	return "", false
}

func (t *toolset) translateError(ctx context.Context, toolName string, err error) error {
	if err == nil {
		return nil
	}
	if message, ok := sanitizedMessage(err); ok {
		errlog.LogInternalError(ctx, fmt.Errorf("tool %s: %w", toolName, err))

		return errors.New(message)
	}
	if agentFacing(err) {
		return err
	}
	errlog.LogInternalError(ctx, fmt.Errorf("tool %s: %w", toolName, err))

	return errInternalError
}
