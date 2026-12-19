package mcp

import (
	"strconv"
	"strings"

	"github.com/google/uuid"
	domainexpense "github.com/pl3lee/chipin/api/internal/domain/expense"
	domaingroup "github.com/pl3lee/chipin/api/internal/domain/group"
	"github.com/pl3lee/chipin/api/internal/domain/money"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
)

const you = "you"

func personLabel(user domainuser.User, actorID uuid.UUID) string {
	if user.ID == actorID {
		return you
	}
	if strings.TrimSpace(user.Name) == "" {
		return "unknown person"
	}

	return strings.TrimSpace(user.Name)
}

func personViewLabel(person PersonView, actorID uuid.UUID) string {
	if person.ID == actorID.String() {
		return you
	}
	if strings.TrimSpace(person.Name) == "" {
		return "unknown person"
	}

	return strings.TrimSpace(person.Name)
}

func joinLabels(labels []string) string {
	switch len(labels) {
	case 0:
		return "nobody"
	case 1:
		return labels[0]
	case 2:
		return labels[0] + " and " + labels[1]
	default:
		return strings.Join(labels[:len(labels)-1], ", ") + " and " + labels[len(labels)-1]
	}
}

func groupPhrase(groupName string) string {
	trimmed := strings.TrimSpace(groupName)
	if trimmed == "" {
		return ""
	}

	return " in " + trimmed
}

func payerPhrase(payers []domainexpense.Payer, actorID uuid.UUID) string {
	if len(payers) == 0 {
		return "nobody paid"
	}
	if len(payers) == 1 {
		return personLabel(payers[0].Person, actorID) + " paid"
	}
	labels := make([]string, 0, len(payers))
	for _, payer := range payers {
		labels = append(labels, personLabel(payer.Person, actorID))
	}

	return joinLabels(labels) + " paid"
}

// sharePhrase lists what each person's share costs: "28.07 each" or "shares:
// you 28.06, Sam Chen 28.07". A share is not a debt, because the payers may be
// owed money themselves.
func sharePhrase(shares []domainexpense.Share, currency money.Currency, actorID uuid.UUID) string {
	labels := make([]string, 0, len(shares))
	common := ""
	equal := len(shares) > 1
	for i, share := range shares {
		amount := decimalAmount(share.OwedMinor, currency)
		if i == 0 {
			common = amount
		}
		if amount != common {
			equal = false
		}
		labels = append(labels, personLabel(share.Person, actorID)+" "+amount)
	}

	return composeShares(labels, common, equal)
}

func shareViewPhrase(shares []ShareView, actorID uuid.UUID) string {
	labels := make([]string, 0, len(shares))
	common := ""
	equal := len(shares) > 1
	for i, share := range shares {
		if i == 0 {
			common = share.Owed
		}
		if share.Owed != common {
			equal = false
		}
		labels = append(labels, personViewLabel(share.Person, actorID)+" "+share.Owed)
	}

	return composeShares(labels, common, equal)
}

func composeShares(labels []string, common string, equal bool) string {
	switch {
	case len(labels) == 0:
		return "nobody owes anything"
	case equal:
		return common + " each"
	default:
		return "shares: " + strings.Join(labels, ", ")
	}
}

// itemPhrase lists each itemized line with its people, or "unclaimed" for a line
// nobody has claimed yet.
func itemPhrase(items []domainexpense.Item, actorID uuid.UUID) string {
	if len(items) == 0 {
		return ""
	}
	parts := make([]string, 0, len(items))
	for _, item := range items {
		people := make([]string, 0, len(item.People))
		for _, person := range item.People {
			people = append(people, personLabel(person, actorID))
		}
		if len(people) == 0 {
			parts = append(parts, strconv.Quote(item.Name)+" unclaimed")
			continue
		}
		parts = append(parts, strconv.Quote(item.Name)+" "+joinLabels(people))
	}

	return "; lines: " + strings.Join(parts, ", ")
}

func expensePhrase(description string, totalMinor int64, currency money.Currency, groupName string) string {
	return `"` + description + `" ` + moneyAmount(totalMinor, currency) + groupPhrase(groupName)
}

func groupPhraseOf(group domaingroup.Group) string {
	label := group.Name + " (" + string(group.Kind) + ", " + group.DefaultCurrency.String() + ", " + memberCount(len(group.Members)) + ")"
	if group.IsArchived() {
		label += ", archived"
	}

	return label
}

func memberCount(count int) string {
	if count == 1 {
		return "1 member"
	}

	return strconv.Itoa(count) + " members"
}

func plural(count int, singular, pluralForm string) string {
	if count == 1 {
		return singular
	}

	return pluralForm
}
