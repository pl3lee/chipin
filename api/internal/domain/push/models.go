package push

import (
	"fmt"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/google/uuid"
	domainactivity "github.com/pl3lee/chipin/api/internal/domain/activity"
	"github.com/pl3lee/chipin/api/internal/domain/money"
)

const BatchDelay = 20 * time.Second

const BatchWindow = 2 * time.Minute

const StaleAfter = time.Hour

const commentLimit = 120

const maxTokenLength = 200

// TitleWithoutGroup is the title of a push about an expense outside a group.
const TitleWithoutGroup = "ChipIn"

type Platform string

const (
	PlatformIOS     Platform = "ios"
	PlatformAndroid Platform = "android"
)

func (p Platform) Valid() bool {
	return p == PlatformIOS || p == PlatformAndroid
}

func ParsePlatform(raw string) (Platform, error) {
	platform := Platform(strings.TrimSpace(raw))
	if !platform.Valid() {
		return "", ErrInvalidPlatform
	}

	return platform, nil
}

// Token is an Expo push token, the address of one phone's notifications.
type Token string

func ParseToken(raw string) (Token, error) {
	token := Token(strings.TrimSpace(raw))
	if err := token.Validate(); err != nil {
		return "", err
	}

	return token, nil
}

// Validate reports whether the token is ExponentPushToken[...] or
// ExpoPushToken[...] of at most 200 characters.
func (t Token) Validate() error {
	value := string(t)
	if value == "" || utf8.RuneCountInString(value) > maxTokenLength {
		return ErrInvalidToken
	}
	for _, prefix := range []string{"ExponentPushToken[", "ExpoPushToken["} {
		if strings.HasPrefix(value, prefix) && strings.HasSuffix(value, "]") && len(value) > len(prefix)+1 {
			return nil
		}
	}

	return ErrInvalidToken
}

// Device is one phone a person has registered for pushes.
type Device struct {
	UserID    uuid.UUID
	Token     Token
	Platform  Platform
	CreatedAt time.Time
	UpdatedAt time.Time
}

// Preferences is which kinds of activity a person wants pushed.
type Preferences struct {
	Expenses bool
	Payments bool
	Comments bool
}

// PreferencesPatch changes the switches it names and leaves the others alone.
type PreferencesPatch struct {
	Expenses *bool
	Payments *bool
	Comments *bool
}

func (p Preferences) Apply(patch PreferencesPatch) Preferences {
	if patch.Expenses != nil {
		p.Expenses = *patch.Expenses
	}
	if patch.Payments != nil {
		p.Payments = *patch.Payments
	}
	if patch.Comments != nil {
		p.Comments = *patch.Comments
	}

	return p
}

// ExpenseContext is the expense a row is about, as it is when the dispatcher
// decides, seen from the recipient: PaidMinor and OwedMinor are nil when the
// recipient has no payer or share row on it.
type ExpenseContext struct {
	ID           uuid.UUID
	Description  string
	TotalMinor   int64
	Currency     money.Currency
	PaidMinor    *int64
	OwedMinor    *int64
	PayerID      uuid.UUID
	PayerName    string
	ReceiverID   uuid.UUID
	ReceiverName string
}

// Involved reports whether the recipient is a payer or has a share row on the
// expense.
func (e ExpenseContext) Involved() bool {
	return e.PaidMinor != nil || e.OwedMinor != nil
}

// EffectMinor is what the expense does for the recipient: paid minus owed.
func (e ExpenseContext) EffectMinor() int64 {
	var paid, owed int64
	if e.PaidMinor != nil {
		paid = *e.PaidMinor
	}
	if e.OwedMinor != nil {
		owed = *e.OwedMinor
	}

	return paid - owed
}

// PendingRow is one activity recipient row waiting for a decision.
type PendingRow struct {
	ActivityID uuid.UUID
	Kind       domainactivity.Kind
	ViaAgent   bool
	ActorID    uuid.UUID
	ActorName  string
	GroupID    uuid.UUID
	GroupName  string
	Expense    ExpenseContext
	Payload    domainactivity.Payload
	Read       bool
	CreatedAt  time.Time
}

// Batch is one person's pending rows with what their decision needs.
type Batch struct {
	UserID      uuid.UUID
	Preferences Preferences
	UnreadCount int64
	Rows        []PendingRow
}

// Decision is what the dispatcher records and sends for one person's rows: no
// push when Sent is empty, otherwise one message all of the sent rows share.
type Decision struct {
	UserID uuid.UUID
	Title  string
	Body   string
	Path   string
	Badge  int
	Sent   []uuid.UUID
}

func (d Decision) Pushes() bool {
	return len(d.Sent) > 0
}

// Messages renders the decision for each of the person's phones.
func (d Decision) Messages(tokens []Token) []Message {
	messages := make([]Message, 0, len(tokens))
	for _, token := range tokens {
		messages = append(messages, Message{
			Token: token,
			Title: d.Title,
			Body:  d.Body,
			Badge: d.Badge,
			Path:  d.Path,
		})
	}

	return messages
}

// Message is one push notification for one phone.
type Message struct {
	Token Token
	Title string
	Body  string
	Badge int
	Path  string
}

// Delivery is what the provider reported for the messages it was handed.
// UnregisteredTokens are the phones Expo says no longer exist.
type Delivery struct {
	UnregisteredTokens []Token
}

// Decider decides one person's pending rows. The dispatcher records the
// decision inside the transaction it read the rows in.
type Decider func(Batch) Decision

// Push is a decided batch and the phones it goes to.
type Push struct {
	Decision Decision
	Tokens   []Token
}

// Due reports whether a person's pending rows go out now: the newest is at
// least BatchDelay old, or the oldest at least BatchWindow old. Rows must be
// ordered oldest first, as the dispatcher reads them.
func Due(rows []PendingRow, now time.Time) bool {
	if len(rows) == 0 {
		return false
	}

	oldest := rows[0].CreatedAt
	newest := rows[len(rows)-1].CreatedAt

	return now.Sub(newest) >= BatchDelay || now.Sub(oldest) >= BatchWindow
}

// Decide turns one person's pending rows into the push they get, and names the
// rows it pushes. Rows it does not push become skipped.
func Decide(batch Batch) Decision {
	decision := Decision{UserID: batch.UserID, Badge: int(batch.UnreadCount)}

	pushed := make([]PendingRow, 0, len(batch.Rows))
	for _, row := range batch.Rows {
		if Pushes(row, batch.UserID, batch.Preferences) {
			pushed = append(pushed, row)
		}
	}

	switch len(pushed) {
	case 0:
		return decision
	case 1:
		decision.Title, decision.Body, decision.Path = messageText(pushed[0], batch.UserID)
		decision.Sent = []uuid.UUID{pushed[0].ActivityID}
		return decision
	default:
		decision.Title = TitleWithoutGroup
		decision.Body = combinedBody(pushed)
		decision.Path = "/activity"
		decision.Sent = make([]uuid.UUID, 0, len(pushed))
		for _, row := range pushed {
			decision.Sent = append(decision.Sent, row.ActivityID)
		}
		return decision
	}
}

// Pushes reports whether one pending row becomes a push for the recipient: its
// kind pushes, the recipient is in the push's audience, its condition holds, the
// preference for that kind is on, and the recipient has not read it yet.
func Pushes(row PendingRow, recipientID uuid.UUID, preferences Preferences) bool {
	if row.ActorID == recipientID || row.Read {
		return false
	}

	switch row.Kind {
	case domainactivity.KindExpenseCreated, domainactivity.KindExpenseDeleted:
		return preferences.Expenses && row.Expense.Involved()
	case domainactivity.KindExpenseUpdated:
		return preferences.Expenses && row.Expense.Involved() && changesMoney(row.Payload.ChangedFields)
	case domainactivity.KindMemberAdded:
		return preferences.Expenses && row.namesPerson(recipientID)
	case domainactivity.KindPaymentRecorded:
		return preferences.Payments && (row.Expense.PayerID == recipientID || row.Expense.ReceiverID == recipientID)
	case domainactivity.KindReminderSent:
		return preferences.Payments && row.namesPerson(recipientID)
	case domainactivity.KindCommentAdded:
		return preferences.Comments && row.Expense.Involved()
	default:
		return false
	}
}

func (r PendingRow) namesPerson(personID uuid.UUID) bool {
	return r.Payload.SubjectPersonID != nil && *r.Payload.SubjectPersonID == personID
}

func changesMoney(changedFields []string) bool {
	for _, field := range changedFields {
		switch field {
		case "amount", "currency", "payers", "split":
			return true
		}
	}

	return false
}

func messageText(row PendingRow, recipientID uuid.UUID) (string, string, string) {
	actor := actorName(row)
	amount := formatAmount(row.Expense.TotalMinor, row.Expense.Currency)

	switch row.Kind {
	case domainactivity.KindExpenseCreated:
		body := fmt.Sprintf("%s added %s.", actor, row.Expense.Description)
		if effect := effectText(row.Expense); effect != "" {
			body += " " + capitalize(effect) + "."
		}
		return expenseTitle(row), body, expensePath(row.Expense.ID)
	case domainactivity.KindExpenseUpdated:
		body := fmt.Sprintf("%s changed %s.", actor, row.Expense.Description)
		if effect := effectText(row.Expense); effect != "" {
			body += " Now " + effect + "."
		}
		return expenseTitle(row), body, expensePath(row.Expense.ID)
	case domainactivity.KindExpenseDeleted:
		return expenseTitle(row), fmt.Sprintf("%s deleted %s (%s).", actor, row.Expense.Description, amount), expensePath(row.Expense.ID)
	case domainactivity.KindMemberAdded:
		return row.GroupName, fmt.Sprintf("%s added you to %s.", actor, row.GroupName), groupPath(row.GroupID)
	case domainactivity.KindPaymentRecorded:
		if recipientID == row.Expense.ReceiverID {
			return expenseTitle(row), fmt.Sprintf("%s paid you %s.", row.Expense.PayerName, amount), expensePath(row.Expense.ID)
		}
		return expenseTitle(row), fmt.Sprintf("%s recorded your %s payment to %s.", actor, amount, row.Expense.ReceiverName), expensePath(row.Expense.ID)
	case domainactivity.KindReminderSent:
		return TitleWithoutGroup, fmt.Sprintf("%s reminded you to settle up.", actor), friendPath(row.ActorID)
	case domainactivity.KindCommentAdded:
		return row.Expense.Description, fmt.Sprintf("%s: %s", actor, cutComment(row.Payload.CommentBody)), expensePath(row.Expense.ID)
	default:
		return "", "", ""
	}
}

func actorName(row PendingRow) string {
	if row.ViaAgent {
		return row.ActorName + " (via agent)"
	}

	return row.ActorName
}

func expenseTitle(row PendingRow) string {
	if row.GroupName != "" {
		return row.GroupName
	}

	return TitleWithoutGroup
}

func effectText(expense ExpenseContext) string {
	switch effect := expense.EffectMinor(); {
	case effect < 0:
		return "you owe " + formatAmount(-effect, expense.Currency)
	case effect > 0:
		return "you get back " + formatAmount(effect, expense.Currency)
	default:
		return ""
	}
}

func formatAmount(minor int64, currency money.Currency) string {
	return money.FormatDecimal(minor, currency) + " " + currency.String()
}

func capitalize(text string) string {
	if text == "" {
		return ""
	}

	first := []rune(text)
	if first[0] >= 'a' && first[0] <= 'z' {
		first[0] -= 'a' - 'A'
	}

	return string(first)
}

func cutComment(comment string) string {
	runes := []rune(comment)
	if len(runes) <= commentLimit {
		return comment
	}

	return string(runes[:commentLimit-1]) + "…"
}

func combinedBody(rows []PendingRow) string {
	first := rows[0]
	others := make(map[uuid.UUID]struct{}, len(rows))
	for _, row := range rows[1:] {
		if row.ActorID == first.ActorID {
			continue
		}
		others[row.ActorID] = struct{}{}
	}

	if len(others) == 0 {
		return fmt.Sprintf("%d updates from %s", len(rows), actorName(first))
	}

	return fmt.Sprintf("%d updates from %s and %d others", len(rows), actorName(first), len(others))
}

func expensePath(expenseID uuid.UUID) string {
	return "/expense/" + expenseID.String()
}

func groupPath(groupID uuid.UUID) string {
	return "/group/" + groupID.String()
}

func friendPath(personID uuid.UUID) string {
	return "/friend/" + personID.String()
}
