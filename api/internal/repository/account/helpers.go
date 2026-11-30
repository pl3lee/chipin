package account

import (
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgtype"
)

func pgtypeUUID(value uuid.UUID) pgtype.UUID {
	if value == uuid.Nil {
		return pgtype.UUID{}
	}

	return pgtype.UUID{Bytes: value, Valid: true}
}

func uuidFromPgtype(value pgtype.UUID) uuid.UUID {
	if !value.Valid {
		return uuid.Nil
	}

	return uuid.UUID(value.Bytes)
}

func pgtypeTimestamptz(value time.Time) pgtype.Timestamptz {
	return pgtype.Timestamptz{Time: value, Valid: true}
}

// textStrings drops the NULLs a nullable column returns as invalid pgtype.Text.
func textStrings(values []pgtype.Text) []string {
	out := make([]string, 0, len(values))
	for _, value := range values {
		if value.Valid && value.String != "" {
			out = append(out, value.String)
		}
	}

	return out
}
