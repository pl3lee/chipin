package user

import (
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgtype"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
)

func pgtypeUUID(value uuid.UUID) pgtype.UUID {
	if value == uuid.Nil {
		return pgtype.UUID{}
	}

	return pgtype.UUID{Bytes: value, Valid: true}
}

// pgtypeText maps the domain's empty string to SQL NULL, which is how a person
// without an email is stored.
func pgtypeText(value string) pgtype.Text {
	if value == "" {
		return pgtype.Text{}
	}

	return pgtype.Text{String: value, Valid: true}
}

func textFromPgtype(value pgtype.Text) string {
	if !value.Valid {
		return ""
	}

	return value.String
}

func pgtypeTimestamptz(value time.Time) pgtype.Timestamptz {
	return pgtype.Timestamptz{Time: value, Valid: true}
}

func timeFromPgtype(value pgtype.Timestamptz) time.Time {
	if !value.Valid {
		return time.Time{}
	}

	return value.Time
}

func toDomainUser(
	id pgtype.UUID,
	email pgtype.Text,
	hasIdentity bool,
	name string,
	avatarURL string,
	defaultCurrency string,
	createdByUserID pgtype.UUID,
	createdAt pgtype.Timestamptz,
	updatedAt pgtype.Timestamptz,
	onboardedAt pgtype.Timestamptz,
	deletedAt pgtype.Timestamptz,
) domainuser.User {
	return domainuser.User{
		ID:              uuidFromPgtype(id),
		HasIdentity:     hasIdentity,
		Email:           textFromPgtype(email),
		Name:            name,
		AvatarURL:       avatarURL,
		DefaultCurrency: defaultCurrency,
		CreatedByUserID: uuidFromPgtype(createdByUserID),
		CreatedAt:       timeFromPgtype(createdAt),
		UpdatedAt:       timeFromPgtype(updatedAt),
		OnboardedAt:     timeFromPgtype(onboardedAt),
		DeletedAt:       timeFromPgtype(deletedAt),
	}
}

func uuidFromPgtype(value pgtype.UUID) uuid.UUID {
	if !value.Valid {
		return uuid.Nil
	}

	return uuid.UUID(value.Bytes)
}
