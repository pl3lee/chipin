package shared

import (
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
)

type PersonBody struct {
	ID            string  `json:"id"`
	Name          string  `json:"name"`
	Email         *string `json:"email"`
	AvatarURL     string  `json:"avatar_url"`
	IsPlaceholder bool    `json:"is_placeholder"`
	IsDeleted     bool    `json:"is_deleted"`
}

func NewPerson(user domainuser.User) PersonBody {
	return PersonBody{
		ID:            user.ID.String(),
		Name:          user.Name,
		Email:         nullableEmail(user.Email),
		AvatarURL:     user.AvatarURL,
		IsPlaceholder: user.IsPlaceholder(),
		IsDeleted:     user.IsDeleted(),
	}
}

func nullableEmail(email string) *string {
	trimmed := email
	if trimmed == "" {
		return nil
	}

	return &trimmed
}
