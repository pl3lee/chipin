// Package moderation masks configured profanity in shared, user-visible text.
package moderation

import (
	"context"
	"regexp"
	"slices"
	"strings"
	"unicode/utf8"

	goaway "github.com/TwiN/go-away"
)

type Field string

const (
	Comment            Field = "comment"
	ExpenseDescription Field = "expense_description"
	ExpenseNotes       Field = "expense_notes"
	ItemName           Field = "item_name"
	PaymentNotes       Field = "payment_notes"
	GroupName          Field = "group_name"
	DisplayName        Field = "display_name"
	ImportFilename     Field = "import_filename"
	AgentName          Field = "agent_name"
)

const Header = "Chipin-Masked-Fields"

var (
	word = regexp.MustCompile(`[\p{L}\p{M}\p{N}_]+`)
	// Use a conservative English dictionary. Whole-word matching leaves names,
	// brands, and non-English words that merely contain a match intact.
	detector = goaway.NewProfanityDetector().
			WithCustomDictionary([]string{
			"asshole", "assholes", "bastard", "bastards", "biatch", "bitch", "bitches", "bitching",
			"bullshit", "cocksucker", "cocksuckers", "cunt", "cunts", "dickhead", "dickheads",
			"douchebag", "douchebags", "dumbass", "dumbasses", "faggot", "faggots", "fuck", "fucked",
			"fucker", "fuckers", "fucking", "fucks", "motherfucker", "motherfuckers", "nigga", "niggas",
			"nigger", "niggers", "niggu", "retard", "retarded", "retards", "shit", "shits", "shitty",
			"slut", "sluts", "twat", "twats", "wanker", "wankers", "whore", "whores",
		}, nil, nil).
		WithSanitizeLeetSpeak(false).
		WithSanitizeSpecialCharacters(false).
		WithSanitizeAccents(false).
		WithExactWord(true)
)

type changesKey struct{}

type Changes struct {
	fields []Field
	report func(string)
}

func Track(ctx context.Context, report func(string)) (context.Context, *Changes) {
	changes := &Changes{report: report}
	return context.WithValue(ctx, changesKey{}, changes), changes
}

func (c *Changes) Fields() string {
	fields := make([]string, len(c.fields))
	for index, field := range c.fields {
		fields[index] = string(field)
	}
	slices.Sort(fields)
	return strings.Join(fields, ", ")
}

// Mask records the field only when a word changed. The detector sees one
// ASCII word at a time because it strips non-ASCII input internally.
func Mask(ctx context.Context, field Field, value string) string {
	masked := Filter(value)
	if masked != value {
		if changes, ok := ctx.Value(changesKey{}).(*Changes); ok && !slices.Contains(changes.fields, field) {
			changes.fields = append(changes.fields, field)
			if changes.report != nil {
				changes.report(changes.Fields())
			}
		}
	}
	return masked
}

// Filter also supports writes whose caller can only determine whether a new
// value was saved after persistence, such as first sign-in.
func Filter(value string) string {
	return word.ReplaceAllStringFunc(value, func(token string) string {
		if len(token) != utf8.RuneCountInString(token) || !detector.IsProfane(token) {
			return token
		}
		return strings.Repeat("*", len(token))
	})
}
