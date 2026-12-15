package mcp

import (
	"context"

	sdk "github.com/modelcontextprotocol/go-sdk/mcp"
	"github.com/pl3lee/chipin/api/internal/domain/moderation"
	domainoauth "github.com/pl3lee/chipin/api/internal/domain/oauth"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
)

const (
	ServerName    = "chipin"
	ServerVersion = "0.1.0"
)

// Instructions is the short guide the server sends when a client connects.
const Instructions = `ChipIn records who paid for shared costs and who owes whom, for friends, households and trips.

- Amounts are decimal strings in an ISO 4217 currency, for example "84.20" or "1200" for JPY. Every result names the currency it is in.
- People, groups and categories accept an id, an exact case-insensitive name, an email, or "me". An ambiguous reference fails with the candidates, a misspelt one fails with the closest names.
- Call get_balances first for an overview of who owes whom, then get_group_balances for one group or explain_balance for one friend to see why a balance is what it is.
- Use dry_run: true on add_expense or update_expense before a large or unusual split: it returns the computed shares and saves nothing.
- convert_balances moves a group's or a friendship's balances into one currency. It changes balances and is undoable, so confirm before converting.
- add_expense defaults to you paying the full amount, the group default split over its live members when both method and participants are omitted (or you and the people you name for a direct expense), the group currency and today. Repeat is none unless you pass it.
- Writes made through this server are recorded in the activity feed as agent activity.`

func NewServer(services Services) *sdk.Server {
	server := sdk.NewServer(
		&sdk.Implementation{
			Name:        ServerName,
			Title:       "ChipIn",
			Version:     ServerVersion,
			Description: "Split shared costs: groups, expenses, payments, balances and settle up.",
		},
		&sdk.ServerOptions{
			Instructions: Instructions,
			SchemaCache:  sdk.NewSchemaCache(),
		},
	)
	tools := &toolset{services: services}
	tools.registerAll(server)

	return server
}

type toolset struct {
	services Services
}

type call struct {
	actor    domainuser.User
	scopes   domainoauth.ScopeSet
	resolver *resolver
}

func (t *toolset) newCall(ctx context.Context) (*call, error) {
	principal, err := principalFromContext(ctx)
	if err != nil {
		return nil, err
	}

	return &call{
		actor:    principal.User,
		scopes:   principal.Scopes,
		resolver: newResolver(principal.User, t.services.People, t.services.Groups),
	}, nil
}

// requireScope refuses a tool the token was not approved for, naming the scope
// the person would have to approve.
func (c *call) requireScope(tool *sdk.Tool) error {
	needed := domainoauth.ScopeWrite
	if tool.Annotations != nil && tool.Annotations.ReadOnlyHint {
		needed = domainoauth.ScopeRead
	}
	if c.scopes.Has(needed) {
		return nil
	}

	return badArgErrorf("this tool needs the %s scope, which this token was not approved for", needed)
}

// registerTool adapts a tool method into the SDK's typed handler: it resolves
// the authenticated caller once and hands the method a call bound to it.
func registerTool[In, Out any](
	server *sdk.Server,
	tools *toolset,
	tool *sdk.Tool,
	run func(context.Context, *call, In) (*sdk.CallToolResult, Out, error),
) {
	sdk.AddTool(server, tool, func(ctx context.Context, _ *sdk.CallToolRequest, in In) (*sdk.CallToolResult, Out, error) {
		var zero Out
		caller, err := tools.newCall(ctx)
		if err != nil {
			return nil, zero, tools.translateError(ctx, tool.Name, err)
		}
		if err := caller.requireScope(tool); err != nil {
			return nil, zero, tools.translateError(ctx, tool.Name, err)
		}
		ctx, changes := moderation.Track(ctx, nil)
		result, out, err := run(ctx, caller, in)
		if err != nil {
			return nil, zero, tools.translateError(ctx, tool.Name, err)
		}

		if fields := changes.Fields(); fields != "" && result != nil {
			result.Content = append(result.Content, &sdk.TextContent{Text: "Profanity was masked in these fields: " + fields + "."})
		}
		return result, out, nil
	})
}

// ChipIn tools only touch the caller's own ledger, never an open world of
// external entities.
var (
	notDestructive = false
	closedWorld    = false
)

func readOnlyTool(name, description string) *sdk.Tool {
	return &sdk.Tool{
		Name:        name,
		Description: description,
		Annotations: &sdk.ToolAnnotations{ReadOnlyHint: true, OpenWorldHint: &closedWorld},
	}
}

func writeTool(name, description string, idempotent bool) *sdk.Tool {
	return &sdk.Tool{
		Name:        name,
		Description: description,
		Annotations: &sdk.ToolAnnotations{DestructiveHint: &notDestructive, IdempotentHint: idempotent, OpenWorldHint: &closedWorld},
	}
}

func destructiveTool(name, description string) *sdk.Tool {
	destructive := true

	return &sdk.Tool{
		Name:        name,
		Description: description,
		Annotations: &sdk.ToolAnnotations{DestructiveHint: &destructive, OpenWorldHint: &closedWorld},
	}
}

func sentence(text string) *sdk.CallToolResult {
	return &sdk.CallToolResult{Content: []sdk.Content{&sdk.TextContent{Text: text}}}
}

func (t *toolset) registerAll(server *sdk.Server) {
	registerTool(server, t, readOnlyTool("whoami", "Report the person this API key acts as, with their id, name, email and default currency. Call it first when you do not know who you are acting for. Example: whoami {} returns {\"person\": {\"id\": \"019d…\", \"name\": \"Alex Rivera\", …}, \"default_currency\": \"USD\"}."), t.whoami)
	registerTool(server, t, readOnlyTool("list_groups", "List the groups you are a member of, most recently active first, each with its members. Archived groups are hidden unless include_archived is true. Example: list_groups {} or list_groups {\"include_archived\": true}."), t.listGroups)
	registerTool(server, t, readOnlyTool("get_group", "Read one group by id or name, with its kind, default currency, simplify_debts switch and current members. Example: get_group {\"group\": \"Lisbon trip\"}."), t.getGroup)
	registerTool(server, t, writeTool("create_group", "Create a group. You always become a member. Members name existing people (person) or create a placeholder for someone who has not signed in yet (name, optional email). Kind is home, trip, couple or other and defaults to other; default_currency defaults to your own. Example: create_group {\"name\": \"Lisbon trip\", \"kind\": \"trip\", \"default_currency\": \"EUR\", \"members\": [{\"person\": \"Sam Chen\"}, {\"name\": \"Grandma\"}]}.", false), t.createGroup)
	registerTool(server, t, writeTool("add_group_member", "Add one person to a group: an existing person by reference, or a new placeholder by name and optional email. Example: add_group_member {\"group\": \"Lisbon trip\", \"person\": \"Sam Chen\"} or {\"group\": \"Lisbon trip\", \"name\": \"Grandma\", \"email\": \"grandma@example.com\"}.", false), t.addGroupMember)
	registerTool(server, t, readOnlyTool("list_friends", "List everyone you can share an expense with, sorted by name: your friends, including placeholders you added. Example: list_friends {}."), t.listFriends)
	registerTool(server, t, writeTool("add_friend", "Add a friend by name and optional email. An existing person with that email becomes a friend; otherwise a placeholder is created for them. Example: add_friend {\"name\": \"Sam Chen\", \"email\": \"sam@example.com\"} or add_friend {\"name\": \"Grandma\"}.", false), t.addFriend)
	registerTool(server, t, readOnlyTool("get_balances", "Read your overall balances: per-currency totals of what you are owed and what you owe, the total converted into your default currency when exchange rates are available, and the per-friend and per-group breakdown. Call it first for an overview of who owes whom. Example: get_balances {}."), t.getBalances)
	registerTool(server, t, readOnlyTool("explain_balance", "Explain your balance with one friend: the net amount per currency, the part each shared group produced, and the part that comes from direct expenses. Example: explain_balance {\"person\": \"Sam Chen\"}."), t.explainBalance)
	registerTool(server, t, readOnlyTool("get_group_balances", "Read one group's balances: every member's net position per currency and the debts to settle, simplified to the fewest transfers when the group's simplify_debts switch is on. Example: get_group_balances {\"group\": \"Lisbon trip\"}."), t.getGroupBalances)
	registerTool(server, t, readOnlyTool("list_expenses", "List expenses and payments you can see, newest first. Filters: group, person (entries involving both of you), query (description or notes), category, kind (expense, payment or conversion), date_from and date_to (YYYY-MM-DD), include_deleted. Returns at most limit rows (default 25, max 100) and a next_cursor for the following page. Example: list_expenses {\"group\": \"Lisbon trip\", \"limit\": 10}."), t.listExpenses)
	registerTool(server, t, readOnlyTool("get_expense", "Read one expense or payment by id, with its payers, computed shares, itemized lines and comments. Example: get_expense {\"expense_id\": \"019d37b7-0003-7aaa-8aaa-000000000040\"}."), t.getExpense)
	registerTool(server, t, writeTool("add_expense", "Add a shared cost. Defaults: you paid the full amount, for a group expense the group default split over its live members when both method and participants are omitted, the live members with the group weights for shares without participants, else the live members with the method you name (or you and the people you name for a direct expense), the group's default currency (else yours), today's date, and the category guessed from the description. An explicit participants list without a method splits equally; exact, percent and adjustment need a value for every participant. Payers are [{person, amount}]; participants are [{person, value}] where value is the exact or adjustment amount in the same decimal form for those methods, a percentage for percent, a weight for shares and omitted for equal; items are [{name, amount, people}] for itemized. dry_run: true returns the computed shares and saves nothing. Example: add_expense {\"description\": \"Dinner\", \"amount\": \"84.20\", \"group\": \"Lisbon trip\", \"participants\": [{\"person\": \"me\"}, {\"person\": \"Sam Chen\"}, {\"person\": \"Alex Rivera\"}]}.", false), t.addExpense)
	registerTool(server, t, writeTool("update_expense", "Replace the fields you pass on one expense and keep the rest: omitted fields, payers, participants and items stay as they are. dry_run: true returns the recomputed shares and saves nothing. Example: update_expense {\"expense_id\": \"019d…\", \"amount\": \"90.00\", \"dry_run\": true}.", true), t.updateExpense)
	registerTool(server, t, destructiveTool("delete_expense", "Delete one expense or payment. The row is kept and can be restored with restore_expense; balances stop counting it. Example: delete_expense {\"expense_id\": \"019d…\"}."), t.deleteExpense)
	registerTool(server, t, writeTool("restore_expense", "Restore one deleted expense or payment so it counts in balances again. Example: restore_expense {\"expense_id\": \"019d…\"}.", true), t.restoreExpense)
	registerTool(server, t, writeTool("claim_items", "Claim lines of an itemized group expense for a person: \"I had this\". Pass the expense id, the lines as ids or exact names, and who the lines are for (defaults to you). Every reference is resolved first, so one wrong line changes nothing; each line is its own claim change with its own activity. Example: claim_items {\"expense\": \"019d…\", \"items\": [\"Wine\"], \"person\": \"Sam Chen\"}.", true), t.claimItems)
	registerTool(server, t, writeTool("unclaim_items", "Remove a person from lines of an itemized group expense. A line nobody is left on is unclaimed again and the payers carry it. Same arguments as claim_items; every reference is resolved first, so one wrong line changes nothing. Example: unclaim_items {\"expense\": \"019d…\", \"items\": [\"Wine\"]}.", true), t.unclaimItems)
	registerTool(server, t, writeTool("record_payment", "Record money one person sent another to settle up. from defaults to you, currency defaults to the group's default currency (else yours), date defaults to today. Same as the settle-up suggestions: you can pass a suggestion's from, to and amount directly. Example: record_payment {\"to\": \"Sam Chen\", \"amount\": \"30.00\", \"group\": \"Lisbon trip\"}.", false), t.recordPayment)
	registerTool(server, t, writeTool("convert_balances", "Move every balance in one group or one friendship into a single currency, the way Splitwise converts balances: each converted currency's net becomes zero and the converted value appears in the target currency. Confirm with the person before you convert; the action is recorded and undoable. Pass a group or a person, and the ISO 4217 target currency. Example: convert_balances {\"group\": \"Lisbon trip\", \"currency\": \"CAD\"}.", false), t.convertBalances)
	registerTool(server, t, readOnlyTool("settle_up_suggestions", "List the payments that would settle up the debts where you are one side, largest first: who pays whom, how much and in which group. Optionally narrow to one group or one counterparty. Example: settle_up_suggestions {\"group\": \"Lisbon trip\"}."), t.settleUpSuggestions)
	registerTool(server, t, writeTool("add_comment", "Comment on one expense. Everyone who can see the expense sees the comment in their activity feed. Example: add_comment {\"expense_id\": \"019d…\", \"body\": \"I paid the taxi in cash.\"}.", false), t.addComment)
	registerTool(server, t, readOnlyTool("list_activity", "Read your activity feed, newest first: expenses, payments, comments, group changes and reminders, with who did it and whether an agent did it. Optionally narrow to one group. Returns at most limit rows (default 25, max 100) and a next_cursor. Example: list_activity {\"group\": \"Lisbon trip\", \"limit\": 10}."), t.listActivity)
	registerTool(server, t, readOnlyTool("list_categories", "List the fixed expense categories with their id, label, section and icon. Use a category id or label in add_expense and update_expense. Example: list_categories {}."), t.listCategories)
}
