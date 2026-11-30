package user

import (
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgtype"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	sqlc "github.com/pl3lee/chipin/api/internal/repository/db/sqlc"
)

func pgtypeUUID(value uuid.UUID) pgtype.UUID {
	if value == uuid.Nil {
		return pgtype.UUID{}
	}

	return pgtype.UUID{Bytes: value, Valid: true}
}

// pgtypeText maps the domain's empty string to SQL NULL, which is how a person
// without an email or without a Google subject is stored.
func pgtypeText(value string) pgtype.Text {
	if value == "" {
		return pgtype.Text{}
	}

	return pgtype.Text{String: value, Valid: true}
}

func pgtypeTimestamptz(value time.Time) pgtype.Timestamptz {
	return pgtype.Timestamptz{Time: value, Valid: true}
}

func toDomainUser(row sqlc.User) domainuser.User {
	return domainuser.User{
		ID:              uuidFromPgtype(row.ID),
		Email:           textFromPgtype(row.Email),
		GoogleSubject:   textFromPgtype(row.GoogleSubject),
		Name:            row.Name,
		AvatarURL:       row.AvatarUrl,
		DefaultCurrency: row.DefaultCurrency,
		CreatedByUserID: uuidFromPgtype(row.CreatedByUserID),
		CreatedAt:       timeFromPgtype(row.CreatedAt),
		UpdatedAt:       timeFromPgtype(row.UpdatedAt),
		DeletedAt:       timeFromPgtype(row.DeletedAt),
	}
}

func uuidFromPgtype(value pgtype.UUID) uuid.UUID {
	if !value.Valid {
		return uuid.Nil
	}

	return uuid.UUID(value.Bytes)
}

func textFromPgtype(value pgtype.Text) string {
	if !value.Valid {
		return ""
	}

	return value.String
}

func timeFromPgtype(value pgtype.Timestamptz) time.Time {
	if !value.Valid {
		return time.Time{}
	}

	return value.Time
}
