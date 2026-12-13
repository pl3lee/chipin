package mcp

import (
	"strings"
	"time"

	"github.com/google/uuid"
	domainactivity "github.com/pl3lee/chipin/api/internal/domain/activity"
	domaincategory "github.com/pl3lee/chipin/api/internal/domain/category"
	domainexpense "github.com/pl3lee/chipin/api/internal/domain/expense"
	domaingroup "github.com/pl3lee/chipin/api/internal/domain/group"
	"github.com/pl3lee/chipin/api/internal/domain/money"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	balanceservice "github.com/pl3lee/chipin/api/internal/service/balance"
	conversionservice "github.com/pl3lee/chipin/api/internal/service/conversion"
)

type PersonView struct {
	ID            string  `json:"id"`
	Name          string  `json:"name"`
	Email         *string `json:"email"`
	IsPlaceholder bool    `json:"is_placeholder"`
	IsDeleted     bool    `json:"is_deleted"`
}

type MoneyView struct {
	Currency string `json:"currency"`
	Amount   string `json:"amount"`
}

type GroupMemberView struct {
	PersonView
	DefaultWeight *int32 `json:"default_weight"`
}

type GroupView struct {
	ID              string            `json:"id"`
	Name            string            `json:"name"`
	Kind            string            `json:"kind"`
	DefaultCurrency string            `json:"default_currency"`
	SimplifyDebts   bool              `json:"simplify_debts"`
	Archived        bool              `json:"archived"`
	CreatedAt       string            `json:"created_at"`
	Members         []GroupMemberView `json:"members"`
}

type GroupRefView struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

type PayerView struct {
	Person PersonView `json:"person"`
	Amount string     `json:"amount"`
}

type ShareView struct {
	Person PersonView `json:"person"`
	Owed   string     `json:"owed"`
	Value  string     `json:"value,omitempty"`
}

type ItemView struct {
	ID     string       `json:"id,omitempty"`
	Name   string       `json:"name"`
	Amount string       `json:"amount"`
	People []PersonView `json:"people"`
}

type ExpenseView struct {
	ID           string      `json:"id"`
	Kind         string      `json:"kind"`
	GroupID      *string     `json:"group_id"`
	GroupName    string      `json:"group_name"`
	Description  string      `json:"description"`
	Category     string      `json:"category"`
	Currency     string      `json:"currency"`
	Total        string      `json:"total"`
	Date         string      `json:"date"`
	Notes        string      `json:"notes"`
	SplitMethod  string      `json:"split_method"`
	Extras       string      `json:"extras"`
	Payers       []PayerView `json:"payers"`
	Shares       []ShareView `json:"shares"`
	Items        []ItemView  `json:"items"`
	Repeat       string      `json:"repeat"`
	CommentCount int         `json:"comment_count"`
	MyEffect     string      `json:"my_effect"`
	CreatedBy    PersonView  `json:"created_by"`
	UpdatedBy    PersonView  `json:"updated_by"`
	CreatedAt    string      `json:"created_at"`
	UpdatedAt    string      `json:"updated_at"`
	DeletedAt    *string     `json:"deleted_at"`
}

type CommentView struct {
	ID        string     `json:"id"`
	Author    PersonView `json:"author"`
	Body      string     `json:"body"`
	CreatedAt string     `json:"created_at"`
}

type ExpenseDetailView struct {
	Expense  ExpenseView   `json:"expense"`
	Comments []CommentView `json:"comments"`
}

type ActivityView struct {
	ID        string              `json:"id"`
	Kind      string              `json:"kind"`
	Actor     *PersonView         `json:"actor"`
	ViaAgent  bool                `json:"via_agent"`
	GroupID   *string             `json:"group_id"`
	GroupName string              `json:"group_name"`
	ExpenseID *string             `json:"expense_id"`
	Payload   ActivityPayloadView `json:"payload"`
	MyEffect  string              `json:"my_effect"`
	CreatedAt string              `json:"created_at"`
	Read      bool                `json:"read"`
}

type ActivityPayloadView struct {
	ExpenseDescription string      `json:"expense_description,omitempty"`
	Total              string      `json:"total,omitempty"`
	Currency           string      `json:"currency,omitempty"`
	ChangedFields      []string    `json:"changed_fields,omitempty"`
	CommentBody        string      `json:"comment_body,omitempty"`
	ItemName           string      `json:"item_name,omitempty"`
	SubjectPerson      *PersonView `json:"subject_person,omitempty"`
}

type CategoryView struct {
	ID           string `json:"id"`
	Label        string `json:"label"`
	Section      string `json:"section"`
	SectionLabel string `json:"section_label"`
	Icon         string `json:"icon"`
}

type CurrencyTotalView struct {
	Currency string `json:"currency"`
	OwedToMe string `json:"owed_to_me"`
	IOwe     string `json:"i_owe"`
	Net      string `json:"net"`
}

type ConvertedTotalView struct {
	Currency  string `json:"currency"`
	OwedToMe  string `json:"owed_to_me"`
	IOwe      string `json:"i_owe"`
	Net       string `json:"net"`
	RatesDate string `json:"rates_date"`
}

// ConvertedBalancesView is a row's balance in the caller's default currency.
type ConvertedBalancesView struct {
	Currency  string `json:"currency"`
	Amount    string `json:"amount"`
	RatesDate string `json:"rates_date"`
}

type FriendBalanceView struct {
	Person    PersonView             `json:"person"`
	Balances  []MoneyView            `json:"balances"`
	Converted *ConvertedBalancesView `json:"converted"`
}

type GroupBalanceView struct {
	GroupID   string                 `json:"group_id"`
	Balances  []MoneyView            `json:"balances"`
	Converted *ConvertedBalancesView `json:"converted"`
}

type BalancesView struct {
	Totals    []CurrencyTotalView `json:"totals"`
	Converted *ConvertedTotalView `json:"converted"`
	Friends   []FriendBalanceView `json:"friends"`
	Groups    []GroupBalanceView  `json:"groups"`
}

type MemberBalanceView struct {
	Person    PersonView             `json:"person"`
	Balances  []MoneyView            `json:"balances"`
	Converted *ConvertedBalancesView `json:"converted"`
}

type DebtView struct {
	From     PersonView `json:"from"`
	To       PersonView `json:"to"`
	Currency string     `json:"currency"`
	Amount   string     `json:"amount"`
}

type GroupBalancesView struct {
	GroupID    string              `json:"group_id"`
	GroupName  string              `json:"group_name"`
	Currency   string              `json:"currency"`
	Simplified bool                `json:"simplified"`
	Members    []MemberBalanceView `json:"members"`
	Debts      []DebtView          `json:"debts"`
}

type GroupBalanceLineView struct {
	GroupID   string                 `json:"group_id"`
	GroupName string                 `json:"group_name"`
	Balances  []MoneyView            `json:"balances"`
	Converted *ConvertedBalancesView `json:"converted"`
}

type FriendBalanceDetailView struct {
	Person    PersonView             `json:"person"`
	Balances  []MoneyView            `json:"balances"`
	Converted *ConvertedBalancesView `json:"converted"`
	Groups    []GroupBalanceLineView `json:"groups"`
	Direct    []MoneyView            `json:"direct"`
}

type SuggestionView struct {
	From     PersonView `json:"from"`
	To       PersonView `json:"to"`
	Currency string     `json:"currency"`
	Amount   string     `json:"amount"`
	GroupID  *string    `json:"group_id"`
}

type SettleUpView struct {
	Suggestions []SuggestionView `json:"suggestions"`
}

type ConversionLegView struct {
	Person PersonView  `json:"person"`
	From   []MoneyView `json:"from"`
	To     MoneyView   `json:"to"`
}

type ConversionView struct {
	ID        string              `json:"id"`
	Scope     string              `json:"scope"`
	GroupID   *string             `json:"group_id"`
	Currency  string              `json:"currency"`
	RatesDate string              `json:"rates_date"`
	CreatedBy PersonView          `json:"created_by"`
	CreatedAt string              `json:"created_at"`
	DeletedAt *string             `json:"deleted_at"`
	Legs      []ConversionLegView `json:"legs"`
}

func newPersonView(user domainuser.User) PersonView {
	view := PersonView{
		ID:            user.ID.String(),
		Name:          user.Name,
		IsPlaceholder: user.IsPlaceholder(),
		IsDeleted:     user.IsDeleted(),
	}
	if trimmed := strings.TrimSpace(user.Email); trimmed != "" {
		view.Email = &trimmed
	}

	return view
}

func newOptionalPersonView(user domainuser.User) *PersonView {
	if user.ID == uuid.Nil {
		return nil
	}
	view := newPersonView(user)

	return &view
}

func newGroupView(group domaingroup.Group) GroupView {
	members := make([]GroupMemberView, 0, len(group.Members))
	for _, member := range group.Members {
		members = append(members, GroupMemberView{
			PersonView:    newPersonView(member.User),
			DefaultWeight: group.EffectiveWeight(member.User.ID),
		})
	}

	return GroupView{
		ID:              group.ID.String(),
		Name:            group.Name,
		Kind:            string(group.Kind),
		DefaultCurrency: group.DefaultCurrency.String(),
		SimplifyDebts:   group.SimplifyDebts,
		Archived:        group.IsArchived(),
		CreatedAt:       formatTimestamp(group.CreatedAt),
		Members:         members,
	}
}

func newGroupMemberView(group domaingroup.Group, member domaingroup.Member) GroupMemberView {
	return GroupMemberView{
		PersonView:    newPersonView(member.User),
		DefaultWeight: group.EffectiveWeight(member.User.ID),
	}
}

func newGroupRefView(group domaingroup.Group) GroupRefView {
	return GroupRefView{ID: group.ID.String(), Name: group.Name}
}

func newExpenseView(expense domainexpense.Expense) ExpenseView {
	view := ExpenseView{
		ID:           expense.ID.String(),
		Kind:         string(expense.Kind),
		GroupID:      optionalUUIDString(expense.GroupID),
		GroupName:    expense.GroupName,
		Description:  expense.Description,
		Category:     string(expense.Category),
		Currency:     expense.Currency.String(),
		Total:        decimalAmount(expense.TotalMinor, expense.Currency),
		Date:         expense.Date.Format(time.DateOnly),
		Notes:        expense.Notes,
		SplitMethod:  string(expense.SplitMethod),
		Extras:       decimalAmount(expense.ExtrasMinor, expense.Currency),
		Payers:       make([]PayerView, 0, len(expense.Payers)),
		Shares:       make([]ShareView, 0, len(expense.Shares)),
		Items:        make([]ItemView, 0, len(expense.Items)),
		Repeat:       string(expense.Repeat),
		CommentCount: expense.CommentCount,
		MyEffect:     decimalAmount(expense.MyEffectMinor, expense.Currency),
		CreatedBy:    newPersonView(expense.CreatedBy),
		UpdatedBy:    newPersonView(expense.UpdatedBy),
		CreatedAt:    formatTimestamp(expense.CreatedAt),
		UpdatedAt:    formatTimestamp(expense.UpdatedAt),
		DeletedAt:    optionalTimestamp(expense.DeletedAt),
	}
	for _, payer := range expense.Payers {
		view.Payers = append(view.Payers, PayerView{
			Person: newPersonView(payer.Person),
			Amount: decimalAmount(payer.PaidMinor, expense.Currency),
		})
	}
	for _, share := range expense.Shares {
		view.Shares = append(view.Shares, ShareView{
			Person: newPersonView(share.Person),
			Owed:   decimalAmount(share.OwedMinor, expense.Currency),
			Value:  share.Value,
		})
	}
	for _, item := range expense.Items {
		view.Items = append(view.Items, newItemView(expense, item))
	}

	return view
}

func newItemView(expense domainexpense.Expense, item domainexpense.Item) ItemView {
	people := make([]PersonView, 0, len(item.People))
	for _, person := range item.People {
		people = append(people, newPersonView(person))
	}
	id := ""
	if item.ID != uuid.Nil {
		id = item.ID.String()
	}

	return ItemView{
		ID:     id,
		Name:   item.Name,
		Amount: decimalAmount(item.AmountMinor, expense.Currency),
		People: people,
	}
}

func newExpensesView(expenses []domainexpense.Expense) []ExpenseView {
	out := make([]ExpenseView, 0, len(expenses))
	for _, expense := range expenses {
		out = append(out, newExpenseView(expense))
	}

	return out
}

func newCommentView(comment domainexpense.Comment) CommentView {
	return CommentView{
		ID:        comment.ID.String(),
		Author:    newPersonView(comment.Author),
		Body:      comment.Body,
		CreatedAt: formatTimestamp(comment.CreatedAt),
	}
}

func newCommentsView(comments []domainexpense.Comment) []CommentView {
	out := make([]CommentView, 0, len(comments))
	for _, comment := range comments {
		out = append(out, newCommentView(comment))
	}

	return out
}

func newActivityView(item domainactivity.FeedItem) ActivityView {
	view := ActivityView{
		ID:        item.ID.String(),
		Kind:      string(item.Kind),
		Actor:     newOptionalPersonView(item.Actor),
		ViaAgent:  item.ViaAgent,
		GroupID:   optionalUUIDString(item.GroupID),
		GroupName: item.GroupName,
		ExpenseID: optionalUUIDString(item.ExpenseID),
		Payload:   newActivityPayloadView(item.Payload, item.SubjectPerson),
		MyEffect:  decimalAmount(item.MyEffectMinor, money.Currency(item.Payload.Currency)),
		CreatedAt: formatTimestamp(item.CreatedAt),
		Read:      item.Read,
	}

	return view
}

func newActivityPayloadView(payload domainactivity.Payload, subject *domainuser.User) ActivityPayloadView {
	view := ActivityPayloadView{
		ExpenseDescription: payload.ExpenseDescription,
		Currency:           payload.Currency,
		ChangedFields:      payload.ChangedFields,
		CommentBody:        payload.CommentBody,
		ItemName:           payload.ItemName,
		SubjectPerson:      newOptionalPersonView(derefUser(subject)),
	}
	if payload.TotalMinor != nil {
		view.Total = decimalAmount(*payload.TotalMinor, money.Currency(payload.Currency))
	}

	return view
}

func newCategoryView(entry domaincategory.Category) CategoryView {
	return CategoryView{
		ID:           string(entry.ID),
		Label:        entry.Label,
		Section:      string(entry.Section),
		SectionLabel: entry.SectionLabel,
		Icon:         entry.Icon,
	}
}

func newCategoriesView(entries []domaincategory.Category) []CategoryView {
	out := make([]CategoryView, 0, len(entries))
	for _, entry := range entries {
		out = append(out, newCategoryView(entry))
	}

	return out
}

func newMoneyViews(amounts []money.Money) []MoneyView {
	out := make([]MoneyView, 0, len(amounts))
	for _, amount := range amounts {
		out = append(out, MoneyView{
			Currency: amount.Currency.String(),
			Amount:   decimalAmount(amount.AmountMinor, amount.Currency),
		})
	}

	return out
}

func newBalancesView(result balanceservice.BalancesOutput) BalancesView {
	view := BalancesView{
		Totals:  make([]CurrencyTotalView, 0, len(result.Totals)),
		Friends: make([]FriendBalanceView, 0, len(result.Friends)),
		Groups:  make([]GroupBalanceView, 0, len(result.Groups)),
	}
	for _, total := range result.Totals {
		view.Totals = append(view.Totals, CurrencyTotalView{
			Currency: total.Currency.String(),
			OwedToMe: decimalAmount(total.OwedToMeMinor, total.Currency),
			IOwe:     decimalAmount(total.IOweMinor, total.Currency),
			Net:      decimalAmount(total.NetMinor, total.Currency),
		})
	}
	if result.Converted != nil {
		view.Converted = &ConvertedTotalView{
			Currency:  result.Converted.Currency.String(),
			OwedToMe:  decimalAmount(result.Converted.OwedToMeMinor, result.Converted.Currency),
			IOwe:      decimalAmount(result.Converted.IOweMinor, result.Converted.Currency),
			Net:       decimalAmount(result.Converted.NetMinor, result.Converted.Currency),
			RatesDate: result.Converted.RatesDate,
		}
	}
	for _, friend := range result.Friends {
		view.Friends = append(view.Friends, FriendBalanceView{
			Person:    newPersonView(friend.Person),
			Balances:  newMoneyViews(friend.Balances),
			Converted: newConvertedBalancesView(friend.Converted),
		})
	}
	for _, group := range result.Groups {
		view.Groups = append(view.Groups, GroupBalanceView{
			GroupID:   group.GroupID.String(),
			Balances:  newMoneyViews(group.Balances),
			Converted: newConvertedBalancesView(group.Converted),
		})
	}

	return view
}

func newGroupBalancesView(result balanceservice.GroupBalancesOutput, groupID, groupName string) GroupBalancesView {
	view := GroupBalancesView{
		GroupID:    groupID,
		GroupName:  groupName,
		Simplified: result.Simplified,
		Members:    make([]MemberBalanceView, 0, len(result.Members)),
		Debts:      make([]DebtView, 0, len(result.Debts)),
	}
	for _, member := range result.Members {
		view.Members = append(view.Members, MemberBalanceView{
			Person:    newPersonView(member.Person),
			Balances:  newMoneyViews(member.Balances),
			Converted: newConvertedBalancesView(member.Converted),
		})
	}
	for _, debt := range result.Debts {
		view.Debts = append(view.Debts, DebtView{
			From:     newPersonView(debt.From),
			To:       newPersonView(debt.To),
			Currency: debt.Currency.String(),
			Amount:   decimalAmount(debt.AmountMinor, debt.Currency),
		})
	}

	return view
}

func newFriendBalanceDetailView(result balanceservice.FriendBalanceOutput) FriendBalanceDetailView {
	view := FriendBalanceDetailView{
		Person:    newPersonView(result.Person),
		Balances:  newMoneyViews(result.Balances),
		Converted: newConvertedBalancesView(result.Converted),
		Groups:    make([]GroupBalanceLineView, 0, len(result.Groups)),
		Direct:    newMoneyViews(result.Direct),
	}
	for _, group := range result.Groups {
		view.Groups = append(view.Groups, GroupBalanceLineView{
			GroupID:   group.GroupID.String(),
			GroupName: group.GroupName,
			Balances:  newMoneyViews(group.Balances),
			Converted: newConvertedBalancesView(group.Converted),
		})
	}

	return view
}

func newSettleUpView(result balanceservice.SettleUpOutput) SettleUpView {
	view := SettleUpView{Suggestions: make([]SuggestionView, 0, len(result.Suggestions))}
	for _, suggestion := range result.Suggestions {
		item := SuggestionView{
			From:     newPersonView(suggestion.From),
			To:       newPersonView(suggestion.To),
			Currency: suggestion.Currency.String(),
			Amount:   decimalAmount(suggestion.AmountMinor, suggestion.Currency),
		}
		if suggestion.GroupID != nil {
			groupID := suggestion.GroupID.String()
			item.GroupID = &groupID
		}
		view.Suggestions = append(view.Suggestions, item)
	}

	return view
}

func newConvertedBalancesView(converted *balanceservice.ConvertedBalances) *ConvertedBalancesView {
	if converted == nil {
		return nil
	}

	return &ConvertedBalancesView{
		Currency:  converted.Currency.String(),
		Amount:    decimalAmount(converted.AmountMinor, converted.Currency),
		RatesDate: converted.RatesDate,
	}
}

func newConversionView(conversion conversionservice.Conversion) ConversionView {
	legs := make([]ConversionLegView, 0, len(conversion.Legs))
	for _, leg := range conversion.Legs {
		legs = append(legs, ConversionLegView{
			Person: newPersonView(leg.Person),
			From:   newMoneyViews(leg.From),
			To:     MoneyView{Currency: leg.To.Currency.String(), Amount: decimalAmount(leg.To.AmountMinor, leg.To.Currency)},
		})
	}

	return ConversionView{
		ID:        conversion.ID.String(),
		Scope:     string(conversion.Scope),
		GroupID:   optionalUUIDString(conversion.GroupID),
		Currency:  conversion.Currency.String(),
		RatesDate: conversion.RatesDate,
		CreatedBy: newPersonView(conversion.CreatedBy),
		CreatedAt: formatTimestamp(conversion.CreatedAt),
		DeletedAt: optionalTimestamp(conversion.DeletedAt),
		Legs:      legs,
	}
}

func optionalUUIDString(value uuid.UUID) *string {
	if value == uuid.Nil {
		return nil
	}
	rendered := value.String()

	return &rendered
}

func optionalTimestamp(value time.Time) *string {
	if value.IsZero() {
		return nil
	}
	rendered := formatTimestamp(value)

	return &rendered
}

func formatTimestamp(value time.Time) string {
	if value.IsZero() {
		return ""
	}

	return value.UTC().Format(time.RFC3339)
}

func derefUser(user *domainuser.User) domainuser.User {
	if user == nil {
		return domainuser.User{}
	}

	return *user
}
