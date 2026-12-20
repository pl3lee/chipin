package user

import (
	"strings"
	"time"
	"unicode"

	"github.com/google/uuid"
)

const DefaultCurrency = "USD"

// DeletedPersonName is the name every surface shows for a person who deleted
// their account. The name column is rewritten to it, so a read never has to
// look at DeletedAt to say it.
const DeletedPersonName = "Deleted user"

// NewPlaceholder constructs a group member who has not signed in yet.
func NewPlaceholder(id uuid.UUID, name string, createdBy uuid.UUID, now time.Time) User {
	return User{
		ID: id, Name: strings.TrimSpace(name), DefaultCurrency: DefaultCurrency,
		CreatedByUserID: createdBy, CreatedAt: now, UpdatedAt: now,
	}
}

// AvatarUpdate replaces one person's avatar URL and returns the URL it replaced.
type AvatarUpdate struct {
	UserID    uuid.UUID
	AvatarURL string
	UpdatedAt time.Time
}

type User struct {
	ID uuid.UUID
	// HasIdentity reports whether a sign-in identity points at this person.
	// Membership is the existence of a sign_in_identities row, so the queries
	// compute it rather than a column duplicating it.
	HasIdentity     bool
	Email           string
	Name            string
	AvatarURL       string
	DefaultCurrency string
	CreatedByUserID uuid.UUID
	CreatedAt       time.Time
	UpdatedAt       time.Time
	// OnboardedAt is when the person finished the first-run flow.
	OnboardedAt time.Time
	// DeletedAt is set when the person deleted their account. The row stays so
	// shared records still add up, and the person reads as a deleted person.
	DeletedAt time.Time
}

// IsPlaceholder reports whether the person was added by someone else and has
// not signed in with any provider yet: a placeholder holds no identity. A
// deleted person also holds none, but is not a placeholder: nobody can claim it,
// add it to a new expense, invite it or befriend it.
func (u User) IsPlaceholder() bool {
	return !u.IsDeleted() && !u.HasIdentity
}

// IsDeleted reports whether the person deleted their account. The row is kept,
// so the person still appears in the records that name them.
func (u User) IsDeleted() bool {
	return !u.DeletedAt.IsZero()
}

// NeedsOnboarding reports whether the person has not finished the first-run flow.
func (u User) NeedsOnboarding() bool {
	return !u.IsDeleted() && u.OnboardedAt.IsZero()
}

func (u User) NormalizedEmail() string {
	return strings.TrimSpace(strings.ToLower(u.Email))
}

func (u User) NormalizedName() string {
	return strings.TrimSpace(u.Name)
}

// NormalizedDefaultCurrency upper-cases the currency code and falls back to
// DefaultCurrency, which is the column default in the users table.
func (u User) NormalizedDefaultCurrency() string {
	normalized := strings.TrimSpace(strings.ToUpper(u.DefaultCurrency))
	if normalized == "" {
		return DefaultCurrency
	}

	return normalized
}

// IsValidCurrency reports whether the value is an ISO 4217-style code: exactly
// three uppercase ASCII letters, which is also the users.default_currency CHECK.
func IsValidCurrency(value string) bool {
	if len(value) != 3 {
		return false
	}

	for _, r := range value {
		if r > unicode.MaxASCII || !unicode.IsUpper(r) {
			return false
		}
	}

	return true
}
