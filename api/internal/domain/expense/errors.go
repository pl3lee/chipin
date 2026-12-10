package expense

import "errors"

var (
	ErrClaimRosterChanged           = errors.New("group members changed; try splitting among everyone again")
	ErrClaimConfirmationUnavailable = errors.New("claim confirmation is only available for a group expense with item claiming enabled")
	ErrExpenseNotFound              = errors.New("expense not found")
	ErrExpenseDeleted               = errors.New("expense is deleted")
	ErrCommentNotFound              = errors.New("comment not found")
	ErrScheduleNotFound             = errors.New("recurring schedule not found")
	ErrExpenseForbidden             = errors.New("not allowed to see this expense")
	ErrInvalidKind                  = errors.New("kind")
	ErrInvalidDescription           = errors.New("description")
	ErrInvalidTotal                 = errors.New("total")
	ErrInvalidCurrency              = errors.New("currency")
	ErrInvalidDate                  = errors.New("date")
	ErrInvalidCategory              = errors.New("category")
	ErrInvalidRepeat                = errors.New("repeat")
	ErrInvalidPayers                = errors.New("payers")
	ErrInvalidSplit                 = errors.New("split")
	ErrInvalidItem                  = errors.New("item")
	ErrExpenseItemNotFound          = errors.New("expense item not found")
	ErrUnclaimedRepeat              = errors.New("a repeating expense cannot have unclaimed lines")
	ErrClaimDeletedPerson           = errors.New("a deleted person cannot take part in an expense")
	ErrClaimNotItemized             = errors.New("only lines of an itemized group expense can be claimed")
	ErrInvalidPerson                = errors.New("person")
	ErrPersonNotFound               = errors.New("person not found")
	ErrGroupNotFound                = errors.New("group not found")
	ErrPersonNotInGroup             = errors.New("person is not a current group member")
	ErrNotInvolved                  = errors.New("you must be a payer or participant")
	ErrSelfPayment                  = errors.New("a payment needs two different people")
	ErrNotPayment                   = errors.New("expense is not a payment")
	ErrPaymentRepeat                = errors.New("a payment cannot repeat")
	ErrCommentNotAuthor             = errors.New("only the comment author can delete a comment")
	ErrInvalidComment               = errors.New("comment")
	ErrNotExpense                   = errors.New("expense is a payment")
	ErrConversionLeg                = errors.New("entry belongs to a currency conversion")
	ErrReceiptNotFound              = errors.New("receipt not found")
	ErrReceiptUnsupported           = errors.New("receipt file type is not supported")
	ErrReceiptTooLarge              = errors.New("receipt file is too large")
	ErrReceiptEmpty                 = errors.New("receipt file is empty")
)

// PersonNotInGroupError names the payer or participant who is not a current
// member of the expense's group so the API can say who is missing.
type PersonNotInGroupError struct {
	PersonName string
}

func (e *PersonNotInGroupError) Error() string {
	return e.PersonName + " is not a current member of this group"
}

func (e *PersonNotInGroupError) Is(target error) bool {
	return target == ErrPersonNotInGroup
}
