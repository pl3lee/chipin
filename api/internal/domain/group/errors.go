package group

import "errors"

var (
	ErrGroupNotFound        = errors.New("group not found")
	ErrMemberNotFound       = errors.New("group member not found")
	ErrNotMember            = errors.New("not a group member")
	ErrAlreadyMember        = errors.New("already a group member")
	ErrInvalidName          = errors.New("invalid group name")
	ErrInvalidKind          = errors.New("invalid group kind")
	ErrInvalidCurrency      = errors.New("invalid group currency")
	ErrInvalidWeight        = errors.New("invalid group member weight")
	ErrInvalidMember        = errors.New("invalid group member")
	ErrInviteNotFound       = errors.New("invite not found")
	ErrClaimNotAllowed      = errors.New("placeholder cannot be claimed")
	ErrClaimAlreadyMember   = errors.New("claimer is already a group member")
	ErrClaimExpenseConflict = errors.New("claimer and placeholder share an expense")
	ErrBalanceNotSettled    = errors.New("balance not settled")
	ErrGroupNotArchived     = errors.New("group not archived")
)
