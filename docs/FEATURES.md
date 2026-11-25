# ChipIn — feature surface

Everything Splitwise ships, including the Pro tier. Free-tier limits exist as entitlements so the
product behaves like the real thing; the "Pro" plan unlocks everything and defaults on for admins.

## Core (free)

- Google sign-in (OAuth 2.0 web client, hand-rolled OIDC). `AUTH_MODE=google` — the shipped
  setup — makes it the only way in, so no password form and no username box. Google accounts get
  a username derived from the email.
- Email/password accounts (verification, reset, change password) remain available behind
  `AUTH_MODE=password`; `AUTH_MODE=simple` is the username-only demo mode (anyone can become
  anyone — do not expose it).
- Friends: add by email or username, accept/decline requests, per-friend balance.
- Groups: trip / household / couple / other, emoji, members (including guests not yet on ChipIn),
  invite links, archive and restore.
- Expenses: description, amount, currency, date, category, notes, payer(s), participants.
  - Split modes: equal, shares, percent, exact amounts, adjustment (+/-), itemized by line item.
  - Multiple payers ("Alice paid $40, Bob paid $10").
  - Reimbursable flag.
  - Edit with full revision history; soft delete + restore.
  - Comments per expense.
  - Receipt attachments (image/PDF).
- Settle up: record payments between members, cash/bank/Venmo/PayPal/other, in group or friend context.
- Balances: per group, per friend, global "you are owed / you owe".
- Simplify debts (per group toggle + global view) using a minimum-cash-flow solver.
- Activity feed per group and global, with actor + payload.
- Notification inbox with unread badge, mark-all-read, per-category preferences.
- Search expenses (description, notes, category, amount range, date range).
- Daily expense entry limit on free plan (Pro removes it) — configured in entitlements.

## Pro

- Unlimited expenses and unlimited groups.
- Charts & insights: spend by category, by month, by group, top expenses, average, trend.
- Budgets per category / group / overall, with progress and pace.
- Multi-currency: per-expense currency + FX rate, group currency, automatic rate refresh,
  converted totals.
- Recurring expenses (daily/weekly/monthly/yearly, interval, end date, pause/resume, run-now).
- Receipt scanning placeholder: upload, preview, attach, itemization helpers.
- CSV export (expenses, balances, settlements) and full account export.
- Expense reminders / settle-up nudges (in-app notifications + email digest jobs).
- Custom categories with icon + colour.
- Default split preferences per group and per user.
- Advanced search filters + saved filters.
- Group totals, per-member totals, month-over-month deltas.
- "Who owes whom" whiteboard with simplified transfer plan.

## Agent surface (differentiator)

- MCP server over Streamable HTTP at `/mcp`.
- auth.md authorization server: discovery (`/.well-known/oauth-protected-resource`,
  `/.well-known/oauth-authorization-server`), registration (`/agent/identity`), claim ceremony
  (`/agent/identity/claim`), token exchange (`/oauth2/token`), revocation (`/oauth2/revoke`).
- Device-code-style claim: the agent gets a `user_code` + `verification_uri`; the human signs in and
  types the code; the agent polls and receives a bearer token.
- Anonymous registration with pre-claim read-only scope; claim upgrades to write scope.
- Agent connections page: list, inspect scopes/last used, revoke.
- Audit log of every agent action (agent_events).
