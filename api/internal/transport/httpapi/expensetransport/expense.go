// Package expensetransport owns the Expense JSON shape and the ExpenseInput
// request shape the REST API, MCP tools and balances views share.
package expensetransport

import (
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
	domaincategory "github.com/pl3lee/chipin/api/internal/domain/category"
	domainexpense "github.com/pl3lee/chipin/api/internal/domain/expense"
	domainmoney "github.com/pl3lee/chipin/api/internal/domain/money"
	domainsplit "github.com/pl3lee/chipin/api/internal/domain/split"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	persontransport "github.com/pl3lee/chipin/api/internal/transport/httpapi/persontransport"
)

type Payer struct {
	Person    persontransport.Person `json:"person"`
	PaidMinor int64                  `json:"paid_minor"`
}

type Share struct {
	Person    persontransport.Person `json:"person"`
	OwedMinor int64                  `json:"owed_minor"`
	Value     string                 `json:"value"`
}

type Item struct {
	ID          string   `json:"id"`
	Name        string   `json:"name"`
	AmountMinor int64    `json:"amount_minor"`
	PersonIDs   []string `json:"person_ids"`
}

// ConvertedExpense is an expense's total, my share of it and my effect on it
// in my default currency, converted at the FX quote date. It is approximate: it
// uses the latest cached rates, not the rate on the expense date.
type ConvertedExpense struct {
	Currency      string `json:"currency"`
	TotalMinor    int64  `json:"total_minor"`
	MyShareMinor  int64  `json:"my_share_minor"`
	MyEffectMinor int64  `json:"my_effect_minor"`
	RatesDate     string `json:"rates_date"`
}

type Expense struct {
	ID                         string                 `json:"id"`
	Kind                       string                 `json:"kind"`
	GroupID                    *string                `json:"group_id"`
	GroupName                  string                 `json:"group_name"`
	Description                string                 `json:"description"`
	Category                   string                 `json:"category"`
	Currency                   string                 `json:"currency"`
	TotalMinor                 int64                  `json:"total_minor"`
	Date                       string                 `json:"date"`
	Notes                      string                 `json:"notes"`
	SplitMethod                string                 `json:"split_method"`
	ExtrasMinor                int64                  `json:"extras_minor"`
	Payers                     []Payer                `json:"payers"`
	Shares                     []Share                `json:"shares"`
	Items                      []Item                 `json:"items"`
	Repeat                     string                 `json:"repeat"`
	RecurringScheduleID        *string                `json:"recurring_schedule_id" doc:"The expense's own schedule while repeat is not none; otherwise the schedule that generated it, if any. Stop a schedule only when repeat is not none."`
	ConversionID               *string                `json:"conversion_id"`
	RatesDate                  *string                `json:"rates_date"`
	Converted                  *ConvertedExpense      `json:"converted,omitempty"`
	ReceiptURL                 *string                `json:"receipt_url"`
	CommentCount               int                    `json:"comment_count"`
	MyEffectMinor              int64                  `json:"my_effect_minor"`
	LetPeopleClaimItems        bool                   `json:"let_people_claim_items,omitempty"`
	NeedsItemClaimConfirmation bool                   `json:"needs_item_claim_confirmation,omitempty"`
	CreatedBy                  persontransport.Person `json:"created_by"`
	UpdatedBy                  persontransport.Person `json:"updated_by"`
	CreatedAt                  string                 `json:"created_at"`
	UpdatedAt                  string                 `json:"updated_at"`
	DeletedAt                  *string                `json:"deleted_at"`
}

type PayerInput struct {
	PersonID  string `json:"person_id"`
	PaidMinor int64  `json:"paid_minor"`
}

type ParticipantInput struct {
	PersonID string `json:"person_id"`
	Value    string `json:"value,omitempty"`
}

type ItemInput struct {
	ID          string   `json:"id,omitempty"`
	Name        string   `json:"name"`
	AmountMinor int64    `json:"amount_minor"`
	PersonIDs   []string `json:"person_ids"`
}

type SplitInput struct {
	Method       string             `json:"method"`
	Participants []ParticipantInput `json:"participants,omitempty"`
	Items        []ItemInput        `json:"items,omitempty"`
	ExtrasMinor  int64              `json:"extras_minor,omitempty"`
}

type Input struct {
	GroupID             *string      `json:"group_id,omitempty"`
	Description         string       `json:"description"`
	Category            string       `json:"category,omitempty"`
	Currency            string       `json:"currency"`
	TotalMinor          int64        `json:"total_minor"`
	Date                string       `json:"date"`
	Notes               string       `json:"notes,omitempty"`
	Payers              []PayerInput `json:"payers"`
	Split               SplitInput   `json:"split"`
	Repeat              string       `json:"repeat,omitempty"`
	LetPeopleClaimItems *bool        `json:"let_people_claim_items,omitempty"`
	ExpectedUpdatedAt   *string      `json:"expected_updated_at,omitempty"`
}

func NewExpense(expense domainexpense.Expense) Expense {
	out := Expense{
		ID:                         expense.ID.String(),
		Kind:                       string(expense.Kind),
		GroupID:                    optionalUUID(expense.GroupID),
		GroupName:                  expense.GroupName,
		Description:                expense.Description,
		Category:                   string(expense.Category),
		Currency:                   expense.Currency.String(),
		TotalMinor:                 expense.TotalMinor,
		Date:                       expense.Date.Format(time.DateOnly),
		Notes:                      expense.Notes,
		SplitMethod:                string(expense.SplitMethod),
		ExtrasMinor:                expense.ExtrasMinor,
		Payers:                     make([]Payer, 0, len(expense.Payers)),
		Shares:                     make([]Share, 0, len(expense.Shares)),
		Items:                      make([]Item, 0, len(expense.Items)),
		Repeat:                     string(expense.Repeat),
		RecurringScheduleID:        optionalUUID(expense.RecurringScheduleID),
		ConversionID:               optionalUUID(expense.ConversionID),
		RatesDate:                  optionalString(expense.ConversionRatesDate),
		Converted:                  newConvertedExpense(expense.Converted),
		CommentCount:               expense.CommentCount,
		MyEffectMinor:              expense.MyEffectMinor,
		LetPeopleClaimItems:        expense.LetPeopleClaimItems,
		NeedsItemClaimConfirmation: expense.NeedsItemClaimConfirmation,
		CreatedBy:                  persontransport.New(expense.CreatedBy),
		UpdatedBy:                  persontransport.New(expense.UpdatedBy),
		CreatedAt:                  expense.CreatedAt.Format(time.RFC3339Nano),
		UpdatedAt:                  expense.UpdatedAt.Format(time.RFC3339Nano),
		DeletedAt:                  optionalTime(expense.DeletedAt),
	}
	if expense.HasReceipt() {
		url := "/v1/expenses/" + expense.ID.String() + "/receipt?v=" + receiptVersion(expense.ReceiptPath)
		out.ReceiptURL = &url
	}
	for _, payer := range expense.Payers {
		out.Payers = append(out.Payers, Payer{
			Person:    persontransport.New(payer.Person),
			PaidMinor: payer.PaidMinor,
		})
	}
	for _, share := range expense.Shares {
		out.Shares = append(out.Shares, Share{
			Person:    persontransport.New(share.Person),
			OwedMinor: share.OwedMinor,
			Value:     share.Value,
		})
	}
	for _, item := range expense.Items {
		personIDs := make([]string, 0, len(item.People))
		for _, person := range item.People {
			personIDs = append(personIDs, person.ID.String())
		}
		out.Items = append(out.Items, Item{
			ID:          item.ID.String(),
			Name:        item.Name,
			AmountMinor: item.AmountMinor,
			PersonIDs:   personIDs,
		})
	}

	return out
}

// receiptVersion is the opaque cache version of one stored receipt: the digest
// of its file reference, which every write renews. It changes when the file
// changes without moving the expense's own version or exposing the path.
func receiptVersion(path string) string {
	sum := sha256.Sum256([]byte(path))

	return hex.EncodeToString(sum[:])
}

func NewExpenses(expenses []domainexpense.Expense) []Expense {
	out := make([]Expense, 0, len(expenses))
	for _, expense := range expenses {
		out = append(out, NewExpense(expense))
	}

	return out
}

// ToDomain converts a request body into the domain input the expense service
// validates. It only parses wire values; domain rules stay in internal/domain.
func (i Input) ToDomain() (domainexpense.Input, error) {
	groupID, err := parseOptionalUUID(i.GroupID)
	if err != nil {
		return domainexpense.Input{}, fmt.Errorf("group_id must be a uuid")
	}
	date, err := time.Parse(time.DateOnly, i.Date)
	if err != nil {
		return domainexpense.Input{}, fmt.Errorf("date must be a date in YYYY-MM-DD")
	}
	repeat, err := domainexpense.ParseRepeat(i.Repeat)
	if err != nil {
		return domainexpense.Input{}, err
	}
	currency, err := domainmoney.ParseCurrency(i.Currency)
	if err != nil {
		return domainexpense.Input{}, fmt.Errorf("currency must be a three-letter currency code")
	}
	payers := make([]domainexpense.Payer, 0, len(i.Payers))
	for _, payer := range i.Payers {
		personID, parseErr := uuid.Parse(payer.PersonID)
		if parseErr != nil {
			return domainexpense.Input{}, fmt.Errorf("payers must name people by uuid")
		}
		payers = append(payers, domainexpense.Payer{
			Person:    domainuser.User{ID: personID},
			PaidMinor: payer.PaidMinor,
		})
	}
	method, err := domainsplit.ParseMethod(i.Split.Method)
	if err != nil {
		return domainexpense.Input{}, err
	}
	participants := make([]domainexpense.Participant, 0, len(i.Split.Participants))
	for _, participant := range i.Split.Participants {
		personID, parseErr := uuid.Parse(participant.PersonID)
		if parseErr != nil {
			return domainexpense.Input{}, fmt.Errorf("split participants must name people by uuid")
		}
		participants = append(participants, domainexpense.Participant{
			PersonID: personID,
			Value:    participant.Value,
		})
	}
	items := make([]domainexpense.ItemInput, 0, len(i.Split.Items))
	for _, item := range i.Split.Items {
		personIDs := make([]uuid.UUID, 0, len(item.PersonIDs))
		for _, raw := range item.PersonIDs {
			personID, parseErr := uuid.Parse(raw)
			if parseErr != nil {
				return domainexpense.Input{}, fmt.Errorf("split items must name people by uuid")
			}
			personIDs = append(personIDs, personID)
		}
		var itemID uuid.UUID
		if rawID := strings.TrimSpace(item.ID); rawID != "" {
			parsed, parseErr := uuid.Parse(rawID)
			if parseErr != nil {
				return domainexpense.Input{}, fmt.Errorf("split items must name a line id by uuid")
			}
			itemID = parsed
		}
		items = append(items, domainexpense.ItemInput{
			ID:          itemID,
			Name:        item.Name,
			AmountMinor: item.AmountMinor,
			PersonIDs:   personIDs,
		})
	}

	return domainexpense.Input{
		Kind:        domainexpense.KindExpense,
		GroupID:     groupID,
		Description: i.Description,
		Category:    domaincategory.ID(i.Category),
		Currency:    currency,
		TotalMinor:  i.TotalMinor,
		Date:        date,
		Notes:       i.Notes,
		Payers:      payers,
		Split: domainexpense.SplitInput{
			Method:       method,
			Participants: participants,
			Items:        items,
			ExtrasMinor:  i.Split.ExtrasMinor,
		},
		Repeat:              repeat,
		LetPeopleClaimItems: i.LetPeopleClaimItems,
	}, nil
}

func ExpenseID(raw string) (uuid.UUID, error) {
	id, err := uuid.Parse(raw)
	if err != nil || id == uuid.Nil {
		return uuid.Nil, fmt.Errorf("invalid expense id")
	}

	return id, nil
}

func newConvertedExpense(converted *domainexpense.Converted) *ConvertedExpense {
	if converted == nil {
		return nil
	}

	return &ConvertedExpense{
		Currency:      converted.Currency.String(),
		TotalMinor:    converted.TotalMinor,
		MyShareMinor:  converted.MyShareMinor,
		MyEffectMinor: converted.MyEffectMinor,
		RatesDate:     converted.RatesDate,
	}
}

func optionalString(value string) *string {
	if value == "" {
		return nil
	}

	return &value
}

func optionalUUID(value uuid.UUID) *string {
	if value == uuid.Nil {
		return nil
	}
	rendered := value.String()

	return &rendered
}

func optionalTime(value time.Time) *string {
	if value.IsZero() {
		return nil
	}
	rendered := value.UTC().Format(time.RFC3339)

	return &rendered
}

func parseOptionalUUID(raw *string) (uuid.UUID, error) {
	if raw == nil || *raw == "" {
		return uuid.Nil, nil
	}
	value, err := uuid.Parse(*raw)
	if err != nil {
		return uuid.Nil, err
	}

	return value, nil
}
