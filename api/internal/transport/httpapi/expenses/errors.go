package expenses

import (
	"context"
	"errors"
	"net/http"
	"strings"

	"github.com/danielgtaylor/huma/v2"
	domainblock "github.com/pl3lee/chipin/api/internal/domain/block"
	domainexpense "github.com/pl3lee/chipin/api/internal/domain/expense"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	sharedapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/shared"
)

func expenseError(ctx context.Context, err error) error {
	switch {
	case errors.Is(err, domainblock.ErrPersonBlocked):
		return sharedapi.Conflict(sharedapi.ErrorKeyPersonBlocked, "You can't add this person.")
	case errors.Is(err, domainexpense.ErrExpenseNotFound), errors.Is(err, domainexpense.ErrExpenseForbidden):
		return sharedapi.NotFound(sharedapi.ErrorKeyNotFound, "expense not found")
	case errors.Is(err, domainexpense.ErrExpenseChanged):
		return sharedapi.Conflict(sharedapi.ErrorKeyInvalidRequest, domainexpense.ErrExpenseChanged.Error())
	case errors.Is(err, domainexpense.ErrExpenseDeleted):
		return sharedapi.Conflict(sharedapi.ErrorKeyInvalidRequest, "this expense is deleted; restore it first")
	case errors.Is(err, domainexpense.ErrClaimRosterChanged):
		return sharedapi.Conflict(sharedapi.ErrorKeyInvalidRequest, domainexpense.ErrClaimRosterChanged.Error())
	case errors.Is(err, domainexpense.ErrCommentNotFound), errors.Is(err, domainexpense.ErrCommentNotAuthor):
		return sharedapi.NotFound(sharedapi.ErrorKeyNotFound, "comment not found")
	case errors.Is(err, domainexpense.ErrGroupNotFound):
		return sharedapi.NotFound(sharedapi.ErrorKeyNotFound, "group not found")
	case errors.Is(err, domainexpense.ErrScheduleNotFound):
		return sharedapi.NotFound(sharedapi.ErrorKeyNotFound, "recurring schedule not found")
	case errors.Is(err, domainexpense.ErrReceiptNotFound):
		return sharedapi.NotFound(sharedapi.ErrorKeyNotFound, "receipt not found")
	case errors.Is(err, domainexpense.ErrExpenseItemNotFound):
		return sharedapi.NotFound(sharedapi.ErrorKeyNotFound, "item not found")
	case errors.Is(err, domainexpense.ErrReceiptTooLarge):
		return huma.NewError(http.StatusRequestEntityTooLarge, "receipt file must be 10 MB or smaller")
	case errors.Is(err, domainexpense.ErrPersonNotInGroup):
		return sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, err.Error())
	case errors.Is(err, domainexpense.ErrNotInvolved):
		return sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, "you must be a payer or participant of a direct expense")
	case errors.Is(err, domainexpense.ErrPersonNotFound):
		return sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, "a person in this expense no longer exists")
	case errors.Is(err, domainuser.ErrPersonDeleted):
		return sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, "a deleted person cannot take part in a new expense")
	case errors.Is(err, domainexpense.ErrNotPayment):
		return sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, "this entry is not a payment")
	case errors.Is(err, domainexpense.ErrConversionLeg):
		return sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, "this entry is part of a currency conversion; undo the conversion instead")
	case errors.Is(err, domainexpense.ErrNotExpense):
		return sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, "this entry is a payment; update it through /v1/payments")
	case errors.Is(err, domainexpense.ErrSelfPayment):
		return sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, "a payment needs two different people")
	case errors.Is(err, domainexpense.ErrPaymentRepeat):
		return sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, "a payment cannot repeat")
	case errors.Is(err, domainexpense.ErrUnclaimedRepeat), errors.Is(err, domainexpense.ErrClaimDeletedPerson), errors.Is(err, domainexpense.ErrClaimNotItemized), errors.Is(err, domainexpense.ErrClaimConfirmationUnavailable):
		return sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, err.Error())
	case errors.Is(err, domainexpense.ErrReceiptUnsupported):
		return sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, "receipt must be a JPEG, PNG, WebP, HEIC or PDF file")
	case errors.Is(err, domainexpense.ErrReceiptEmpty):
		return sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, "receipt file is empty")
	case errors.Is(err, domainexpense.ErrInvalidSplit):
		return sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, ruleDetail(err, domainexpense.ErrInvalidSplit))
	case errors.Is(err, domainexpense.ErrInvalidDescription),
		errors.Is(err, domainexpense.ErrInvalidTotal),
		errors.Is(err, domainexpense.ErrInvalidCurrency),
		errors.Is(err, domainexpense.ErrInvalidDate),
		errors.Is(err, domainexpense.ErrInvalidCategory),
		errors.Is(err, domainexpense.ErrInvalidRepeat),
		errors.Is(err, domainexpense.ErrInvalidPayers),
		errors.Is(err, domainexpense.ErrInvalidItem),
		errors.Is(err, domainexpense.ErrInvalidPerson),
		errors.Is(err, domainexpense.ErrInvalidKind),
		errors.Is(err, domainexpense.ErrInvalidComment):
		return sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, err.Error())
	default:
		return sharedapi.InternalError(ctx, err)
	}
}

// ruleDetail drops the sentinel prefix from a wrapped rule error so the 422
// detail reads like the split package's own sentence.
func ruleDetail(err error, sentinel error) string {
	message := err.Error()
	prefix := sentinel.Error() + ": "
	if strings.HasPrefix(message, prefix) {
		return strings.TrimPrefix(message, prefix)
	}

	return message
}
