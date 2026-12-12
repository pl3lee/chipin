package person

import "errors"

var (
	ErrInvalidName       = errors.New("invalid person name")
	ErrInvalidEmail      = errors.New("invalid email")
	ErrCannotFriendSelf  = errors.New("cannot add yourself as a friend")
	ErrCannotRemindSelf  = errors.New("cannot remind yourself")
	ErrNoDebtToRemind    = errors.New("the person does not owe you in this balance")
	ErrPlaceholderOnly   = errors.New("only placeholders can be edited")
	ErrEmailInUse        = errors.New("email is already used by another person")
	ErrFriendNotFound    = errors.New("friendship not found")
	ErrBalanceNotSettled = errors.New("balance not settled")
)
