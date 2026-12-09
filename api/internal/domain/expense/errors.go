package expense

import "errors"

var (
	ErrExpenseNotFound     = errors.New("expense not found")
	ErrExpenseDeleted      = errors.New("expense is deleted")
	ErrCommentNotFound     = errors.New("comment not found")
	ErrScheduleNotFound    = errors.New("recurring schedule not found")
	ErrExpenseForbidden    = errors.New("not allowed to see this expense")
	ErrInvalidKind         = errors.New("kind")
	ErrInvalidDescription  = errors.New("description")
	ErrInvalidTotal        = errors.New("total")
	ErrInvalidCurrency     = errors.New("currency")
	ErrInvalidDate         = errors.New("date")
	ErrInvalidCategory     = errors.New("category")
	ErrInvalidRepeat       = errors.New("repeat")
	ErrInvalidPayers       = errors.New("payers")
	ErrInvalidSplit        = errors.New("split")
	ErrInvalidItem         = errors.New("item")
	ErrInvalidPerson       = errors.New("person")
	ErrPersonNotFound      = errors.New("person not found")
	ErrGroupNotFound       = errors.New("group not found")
	ErrPersonNotInGroup    = errors.New("person is not a current group member")
	ErrNotInvolved         = errors.New("you must be a payer or participant")
	ErrSelfPayment         = errors.New("a payment needs two different people")
	ErrNotPayment          = errors.New("expense is not a payment")
	ErrPaymentRepeat       = errors.New("a payment cannot repeat")
	ErrCommentNotAuthor    = errors.New("only the comment author can delete a comment")
	ErrInvalidComment      = errors.New("comment")
	ErrNotExpense          = errors.New("expense is a payment")
	ErrConversionLeg       = errors.New("entry belongs to a currency conversion")
	ErrReceiptNotFound     = errors.New("receipt not found")
	ErrReceiptUnsupported  = errors.New("receipt file type is not supported")
	ErrReceiptTooLarge     = errors.New("receipt file is too large")
	ErrReceiptEmpty        = errors.New("receipt file is empty")
	ErrDraftGroupRequired  = errors.New("a claimable expense needs a group")
	ErrDraftParticipants   = errors.New("draft participants")
	ErrDraftNotParticipant = errors.New("person is not included in the draft")
	ErrDraftItemNotFound   = errors.New("draft item not found")
	ErrDraftRevision       = errors.New("the draft changed and needs another review")
	ErrDraftUnallocated    = errors.New("some items have no assignees")
	ErrDraftUnconfirmed    = errors.New("some participants have not confirmed")
	ErrDraftNotFound       = errors.New("itemized expense draft not found")
	ErrDraftCreator        = errors.New("only the draft creator can make this change")
	ErrDraftPosted         = errors.New("the draft has already been posted")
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
