// Package account holds the rules for deleting a person's account: which
// records stay so other people's balances keep adding up, and what a deleted
// person is left with.
package account

import "errors"

var (
	// ErrPersonNotFound means there is no live person to delete: the row is
	// gone, or it is already a deleted person.
	ErrPersonNotFound = errors.New("person not found")
)
