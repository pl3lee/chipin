package ledgerentries

import (
	"strings"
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

func uuidFromPgtype(value pgtype.UUID) uuid.UUID {
	if !value.Valid {
		return uuid.Nil
	}
	return uuid.UUID(value.Bytes)
}

func pgtypeUUIDs(values []uuid.UUID) []pgtype.UUID {
	converted := make([]pgtype.UUID, 0, len(values))
	for _, value := range values {
		converted = append(converted, pgtypeUUID(value))
	}
	return converted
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

// numericString renders a numeric column as a plain decimal string, trimming
// the padding zeros the fixed scale adds.
func numericString(value pgtype.Numeric) string {
	if !value.Valid || value.Int == nil {
		return ""
	}
	digits := value.Int.Text(10)
	negative := strings.HasPrefix(digits, "-")
	digits = strings.TrimPrefix(digits, "-")
	var rendered string
	switch {
	case value.Exp >= 0:
		rendered = digits + strings.Repeat("0", int(value.Exp))
	case int(-value.Exp) >= len(digits):
		rendered = "0." + strings.Repeat("0", int(-value.Exp)-len(digits)) + digits
	default:
		split := len(digits) + int(value.Exp)
		rendered = digits[:split] + "." + digits[split:]
	}
	if negative {
		rendered = "-" + rendered
	}
	return trimTrailingZeros(rendered)
}

func trimTrailingZeros(value string) string {
	if !strings.Contains(value, ".") {
		return value
	}
	value = strings.TrimSuffix(strings.TrimRight(value, "0"), ".")
	if value == "" || value == "-" {
		return "0"
	}
	return value
}
