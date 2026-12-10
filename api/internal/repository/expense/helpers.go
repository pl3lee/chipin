package expense

import (
	"math/big"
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

func pgtypeUUIDSlice(ids []uuid.UUID) []pgtype.UUID {
	out := make([]pgtype.UUID, 0, len(ids))
	for _, id := range ids {
		out = append(out, pgtypeUUID(id))
	}

	return out
}

func personFromRow(
	id pgtype.UUID,
	hasIdentity bool,
	email pgtype.Text,
	name string,
	avatarURL string,
	defaultCurrency string,
	createdByUserID pgtype.UUID,
	createdAt pgtype.Timestamptz,
	updatedAt pgtype.Timestamptz,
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
		DeletedAt:       timeFromPgtype(deletedAt),
	}
}

// numericText renders a NUMERIC(20,6) split input value the way the client
// typed it, without the trailing zeros the column pads it with.
func numericText(value pgtype.Numeric) string {
	if !value.Valid || value.Int == nil {
		return ""
	}
	if value.Exp >= 0 {
		return value.Int.String() + strings.Repeat("0", int(value.Exp))
	}
	scale := int(-value.Exp)
	digits := new(big.Int).Abs(value.Int).String()
	if len(digits) <= scale {
		digits = strings.Repeat("0", scale-len(digits)+1) + digits
	}
	whole := digits[:len(digits)-scale]
	fraction := strings.TrimRight(digits[len(digits)-scale:], "0")
	render := whole
	if fraction != "" {
		render += "." + fraction
	}
	if value.Int.Sign() < 0 {
		return "-" + render
	}

	return render
}

type expenseRecord struct {
	ID                         pgtype.UUID
	GroupID                    pgtype.UUID
	Kind                       string
	Description                string
	Category                   string
	Currency                   string
	TotalMinor                 int64
	SplitMethod                string
	ExtrasMinor                int64
	ExpenseDate                time.Time
	Notes                      string
	ReceiptPath                pgtype.Text
	ReceiptContentType         pgtype.Text
	RecurringScheduleID        pgtype.UUID
	Repeat                     string
	ConversionID               pgtype.UUID
	RatesDate                  string
	CreatedByUserID            pgtype.UUID
	UpdatedByUserID            pgtype.UUID
	CreatedAt                  pgtype.Timestamptz
	UpdatedAt                  pgtype.Timestamptz
	DeletedAt                  pgtype.Timestamptz
	GroupName                  string
	CommentCount               int64
	MyEffectMinor              int64
	LetPeopleClaimItems        bool
	NeedsItemClaimConfirmation bool
}

func recordFromGetRow(row sqlc.GetExpenseForActorRow) expenseRecord {
	return expenseRecord{
		ID: row.ID, GroupID: row.GroupID, Kind: row.Kind, Description: row.Description,
		Category: row.Category, Currency: row.Currency, TotalMinor: row.TotalMinor,
		SplitMethod: row.SplitMethod, ExtrasMinor: row.ExtrasMinor, ExpenseDate: row.ExpenseDate,
		Notes: row.Notes, ReceiptPath: row.ReceiptPath, ReceiptContentType: row.ReceiptContentType,
		RecurringScheduleID: row.RecurringScheduleID, Repeat: row.Repeat,
		ConversionID: row.ConversionID, RatesDate: row.RatesDate,
		CreatedByUserID: row.CreatedByUserID, UpdatedByUserID: row.UpdatedByUserID,
		CreatedAt: row.CreatedAt, UpdatedAt: row.UpdatedAt, DeletedAt: row.DeletedAt,
		GroupName: row.GroupName, CommentCount: row.CommentCount, MyEffectMinor: row.MyEffectMinor,
		LetPeopleClaimItems: row.LetPeopleClaimItems, NeedsItemClaimConfirmation: row.NeedsItemClaimConfirmation,
	}
}

func recordFromListRow(row sqlc.ListExpensesRow) expenseRecord {
	return expenseRecord{
		ID: row.ID, GroupID: row.GroupID, Kind: row.Kind, Description: row.Description,
		Category: row.Category, Currency: row.Currency, TotalMinor: row.TotalMinor,
		SplitMethod: row.SplitMethod, ExtrasMinor: row.ExtrasMinor, ExpenseDate: row.ExpenseDate,
		Notes: row.Notes, ReceiptPath: row.ReceiptPath, ReceiptContentType: row.ReceiptContentType,
		RecurringScheduleID: row.RecurringScheduleID, Repeat: row.Repeat,
		ConversionID: row.ConversionID, RatesDate: row.RatesDate,
		CreatedByUserID: row.CreatedByUserID, UpdatedByUserID: row.UpdatedByUserID,
		CreatedAt: row.CreatedAt, UpdatedAt: row.UpdatedAt, DeletedAt: row.DeletedAt,
		GroupName: row.GroupName, CommentCount: row.CommentCount, MyEffectMinor: row.MyEffectMinor,
		LetPeopleClaimItems: row.LetPeopleClaimItems, NeedsItemClaimConfirmation: row.NeedsItemClaimConfirmation,
	}
}

func recordFromIDsRow(row sqlc.ListExpenseRowsForActorByIDsRow) expenseRecord {
	return expenseRecord{
		ID: row.ID, GroupID: row.GroupID, Kind: row.Kind, Description: row.Description,
		Category: row.Category, Currency: row.Currency, TotalMinor: row.TotalMinor,
		SplitMethod: row.SplitMethod, ExtrasMinor: row.ExtrasMinor, ExpenseDate: row.ExpenseDate,
		Notes: row.Notes, ReceiptPath: row.ReceiptPath, ReceiptContentType: row.ReceiptContentType,
		RecurringScheduleID: row.RecurringScheduleID, Repeat: row.Repeat,
		ConversionID: row.ConversionID, RatesDate: row.RatesDate,
		CreatedByUserID: row.CreatedByUserID, UpdatedByUserID: row.UpdatedByUserID,
		CreatedAt: row.CreatedAt, UpdatedAt: row.UpdatedAt, DeletedAt: row.DeletedAt,
		GroupName: row.GroupName, CommentCount: row.CommentCount, MyEffectMinor: row.MyEffectMinor,
		LetPeopleClaimItems: row.LetPeopleClaimItems, NeedsItemClaimConfirmation: row.NeedsItemClaimConfirmation,
	}
}

func recordFromExpenseRow(row sqlc.Expense) expenseRecord {
	return expenseRecord{
		ID: row.ID, GroupID: row.GroupID, Kind: row.Kind, Description: row.Description,
		Category: row.Category, Currency: row.Currency, TotalMinor: row.TotalMinor,
		SplitMethod: row.SplitMethod, ExtrasMinor: row.ExtrasMinor, ExpenseDate: row.ExpenseDate,
		Notes: row.Notes, ReceiptPath: row.ReceiptPath, ReceiptContentType: row.ReceiptContentType,
		RecurringScheduleID: row.RecurringScheduleID, Repeat: "none",
		ConversionID:    row.ConversionID,
		CreatedByUserID: row.CreatedByUserID, UpdatedByUserID: row.UpdatedByUserID,
		CreatedAt: row.CreatedAt, UpdatedAt: row.UpdatedAt, DeletedAt: row.DeletedAt,
	}
}
