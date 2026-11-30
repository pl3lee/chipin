// Package persontransport owns the Person JSON shape the REST API returns
// everywhere a person is named: a member or a placeholder.
package persontransport

import (
	"github.com/google/uuid"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
)

type Person struct {
	ID            string  `json:"id"`
	Name          string  `json:"name"`
	Email         *string `json:"email"`
	AvatarURL     string  `json:"avatar_url"`
	IsPlaceholder bool    `json:"is_placeholder"`
	IsDeleted     bool    `json:"is_deleted"`
}

func New(user domainuser.User) Person {
	return Person{
		ID:            user.ID.String(),
		Name:          user.Name,
		Email:         NullableEmail(user.Email),
		AvatarURL:     user.AvatarURL,
		IsPlaceholder: user.IsPlaceholder(),
		IsDeleted:     user.IsDeleted(),
	}
}

// NewPtr maps an optional domain user; a zero user maps to nil.
func NewPtr(user domainuser.User) *Person {
	if user.ID == uuid.Nil {
		return nil
	}

	mapped := New(user)

	return &mapped
}

// NullableEmail returns nil for the empty email so the JSON field is null for
// name-only placeholders.
func NullableEmail(email string) *string {
	if email == "" {
		return nil
	}

	trimmed := email

	return &trimmed
}
