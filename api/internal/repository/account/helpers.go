package account

import (
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgtype"
	domainaccount "github.com/pl3lee/chipin/api/internal/domain/account"
	sqlc "github.com/pl3lee/chipin/api/internal/repository/db/sqlc"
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

func timeFromPgtype(value pgtype.Timestamptz) time.Time {
	if !value.Valid {
		return time.Time{}
	}

	return value.Time
}

func toDomainAppleRevocations(rows []sqlc.AppleTokenRevocation) []domainaccount.AppleTokenRevocation {
	revocations := make([]domainaccount.AppleTokenRevocation, 0, len(rows))
	for _, row := range rows {
		var lastAttemptAt *time.Time
		if row.LastAttemptAt.Valid {
			value := row.LastAttemptAt.Time
			lastAttemptAt = &value
		}
		revocations = append(revocations, domainaccount.AppleTokenRevocation{
			ID:            uuidFromPgtype(row.ID),
			UserID:        uuidFromPgtype(row.UserID),
			ClientID:      row.ClientID,
			RefreshToken:  row.RefreshToken,
			CreatedAt:     timeFromPgtype(row.CreatedAt),
			Attempts:      row.Attempts,
			LastAttemptAt: lastAttemptAt,
		})
	}

	return revocations
}
