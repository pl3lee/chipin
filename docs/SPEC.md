# ChipIn product and API specification

This file is the contract between the API, the web app and the MCP server. The schema lives in
`api/migrations` (`00001_init.sql` is the base schema). Domain words are defined in `CONTEXT.md`.

## Principles

- No paywall, no daily limits. Every feature is on for every person.
- Money is `int64` minor units plus an ISO 4217 currency code. Currency codes in requests are case-insensitive and stored upper case. Never floats. Minor-unit exponent
  comes from `internal/domain/money` (JPY 0, KWD/BHD/JOD/OMR/TND 3, everything else 2).
- REST JSON is snake_case. Amounts on REST are `*_minor` integers. MCP accepts and returns
  decimal strings (`"12.34"`) and converts at its edge.
- A nested value that may be unavailable (`converted`) is left out of the JSON instead of being
  sent as `null`, so a client reads `undefined`/absent.
- IDs are UUIDv7.
- Every list endpoint that can grow uses cursor pagination (`cursor`, `limit`, response
  `next_cursor`).

## Access rules

- A signed-in member can see a group and all its expenses while they are a current member.
- A direct expense (no group) is visible to its payers and participants.
- Anyone who can see an expense can edit, delete, restore and comment on it.
- Placeholders cannot sign in, so they never act; members act on their behalf.
- Sign-up follows `SIGNUP_MODE`. `open` (the default) creates an account for any Google,
  Apple or email sign-in. `invited` is for a private server: a sign-in that would create an account succeeds only
  when the sign-in's subject is already linked, its verified Google email can claim a placeholder,
  or it links to a person whose stored identity is authoritative for the same address (an
  Apple-only member), the sign-in carries a current group invite token, or the email or its domain
  is in `SIGNUP_ALLOWED_EMAILS`. Otherwise the sign-in fails with `signup_closed`. An email
  sign-in is held to the same rule, with its proved address in place of Google's.
  `LOCAL_AUTH_BYPASS` is unaffected. Agent authorization never creates a person, so it needs no
  rule of its own.
- Sign in with Apple is a second way in, when the server has Apple credentials. An Apple
  identity is keyed by Apple's `sub` claim, so a returning person always lands on their own
  account. The first sign-in follows the linking rule below. Apple shares the name only on the
  first authorization; a new person takes that name, else the local part of the email, else
  "ChipIn user". `SIGNUP_MODE` applies to Apple exactly as it does to Google.
- Email sign-in is a third way in, when the server can send mail (see "Email sign-in"). The
  person proves an address by typing back a code the server mailed to it. An email identity is
  keyed by that address, so a returning person lands on the person who holds it, and the first
  sign-in follows the linking rule below. A new person takes the local part of the address as
  their name.
- Connecting a provider from Settings is not a sign-in: it adds one identity to the signed-in
  person and nothing else. It never claims a placeholder, never creates or merges a person, never
  changes the person's name, email or avatar and issues no session, so `SIGNUP_MODE` does not
  apply. The linking rule below belongs to sign-in alone.
- A sign-in uses the person whose subject is already linked. Otherwise its verified email claims
  a matching placeholder when it may. Otherwise it links to an existing person only when its email
  is authoritative, that person holds an identity recorded as authoritative for the same address,
  and the person has no identity of the same provider. Otherwise it creates a separate person. An
  authoritative email is one Google verified for a `@gmail.com` address or a hosted domain,
  one Apple verified and did not relay (`@privaterelay.appleid.com`, Hide My Email), or one a
  person proved with an email sign-in code. A new
  person keeps the sign-in's verified, non-relay email unless another person already owns it;
  linking always needs an authoritative address on both sides.
- A member can be removed from a group (or leave) only when their net balance in that group is
  zero in every currency. A friend can be removed only when the direct and group balances with
  them are zero; removing a friend removes only the explicit friendship, not shared groups.
  Any later write that puts both on one live expense or payment (a new one, an edit, a claimed
  line or a restore) makes them friends again.
- A group can be deleted only by a current member when every member's balance is zero.
- A block between two people (either one blocked the other, see "Blocks") stops new contact
  between them: neither can add the other to a group, join a group by invite while the other is a
  current member, befriend the other, or put both on a direct expense they were not both on
  before. Each answers 409 `person_blocked`. Groups they already share, their balances, group
  expenses in those groups and payments between them keep working, so both can still settle up.
  Accepting an invite to a group the caller is already in returns the group, with no block check.
  A recurring direct expense skips each occurrence while a block stands between any two of its
  people; the schedule stays and resumes after an unblock. Claiming a placeholder is checked
  against the group's live members only: the placeholder's friendships and direct expenses move
  to the claimer as they are. These rules cover what the two people do themselves: a third person
  can still put both in one group, which then works like any shared group (and befriends them, as
  a shared group does), while each stays hidden from the other's people search.

## Deleted persons

A person can delete their account (`DELETE /v1/me`). The person row and every shared record that
names them stay, so other people's balances and history do not move; the person loses every
identity. Deleting is one database transaction (sessions live in Redis and are revoked after it
commits; a session or key that outlives the deletion is refused because the person is deleted).

Kept: expenses, splits, payers, itemized lines, payments, comments, conversions, receipts on those
expenses, activity, history, friendships and group memberships. The person's balance with everyone
else therefore stays exactly as it was, and the other side can still settle it by recording a
payment with the deleted person as the sender or receiver.

Removed: name ("Deleted user"), email, avatar, every sign-in identity, default currency,
sessions, OAuth grants and their tokens, activity read state, the blocks the person made, and the
recurring schedules the person owns. Because the identities are gone, the same provider account that signs up again
becomes a new person with a new id, and a placeholder email can no longer claim the deleted row.

A group is deleted entirely, with its expenses and receipts, only when nobody else shared it: no
other living person is or ever was a member, and no other living person is a payer, participant, item
assignee, payment or conversion party, or commenter on a record in it. Every other group stays, with
the person in it as Deleted user, so a member who settled up and left keeps their history and
balances.

A deleted person cannot sign in (no session or OAuth token authenticates: 401), cannot be added to a new
expense, group, invite or friendship (422), cannot be claimed as a placeholder, and is left out of
`GET /v1/people`. Their identities went with the account, so the provider account they used can be
connected to another person afterwards; the refusal below only covers the identity rows the server
still holds. Reminders to a deleted person are refused (422). A payment settles an existing
balance with them as described above, and an expense they are already on can still be edited by the
survivors as long as they are not added to a different one. A recurring schedule whose template names
a deleted person is stopped on its next run instead of charging them again (the same rule that
stops it when someone left the group). Every surface shows them as "Deleted user" (web, mobile, MCP,
CSV export, which writes deleted people as "Deleted user" and adds a numbered suffix when two
people would share a column name), and `Person.is_deleted` is true so a client can hide actions
that need a live person.

## Split math (`internal/domain/split`)

All functions are pure. Inputs are validated and return typed sentinel errors.

`Allocate(total int64, weights []Weight) []int64`: proportional allocation with the
largest-remainder method. Weights are exact rationals (`big.Rat` or integer numerators over a
common denominator), never floats. Leftover minor units go to the largest fractional remainders;
ties go to the lower person id (string compare of the UUID). Sum of output always equals total.

Methods (participants are distinct person ids):

| method | per-participant value | rule |
| --- | --- | --- |
| `equal` | none | `Allocate(total, 1 each)` |
| `exact` | owed amount in minor units | values must sum to total |
| `percent` | percent as decimal string, up to 4 dp | values must sum to exactly 100; `Allocate(total, percents)` |
| `shares` | positive decimal weight, up to 4 dp | `Allocate(total, shares)` |
| `adjustment` | signed amount in minor units | `base = total - sum(adj)`; `owed_i = Allocate(base, 1 each)_i + adj_i`; base and every owed must be ≥ 0 |
| `itemized` | none (items carry assignees) | each item is `Allocate(item, 1 each)` over its assignees; an **unclaimed** item (no assignees) is `Allocate(item, paid)` over the payers, weighted by what each paid; per-person subtotal; `extras` (tax/tip/fees) is `Allocate(extras, subtotals)`; owed = subtotal + extras share; total must equal sum(items) + extras; participants = union of assignees, plus the payers when an item is unclaimed |

Payers: one or more `(person_id, paid_minor)`, each > 0, summing to total.

Unclaimed items are allowed only on a group expense that does not repeat (see "Item claims").
The split package takes an `AllowUnclaimed` input flag; without it an item with no assignees
fails with `ErrItemNoPeople` as before.

A participant may owe 0 (for example an `exact` value of 0); such rows are dropped before saving.

Payment: payer = sender, single share = receiver, both = total, `split_method = exact`,
`category = payment`.

## Balances (`internal/domain/ledger`)

Inputs are ledger entries (non-deleted expenses and payments) with payers and shares.

- **Net** for person P in currency C = Σ paid − Σ owed over entries in that currency.
- **Pairwise edges** of one entry: build the matrix M[p][q] = what participant p owes payer q,
  with exact value `owed_p * paid_q / total`. Round it so every row sums to `owed_p` and every
  column sums to `paid_q` exactly (controlled rounding): start from the floors, then hand out the
  leftover units, at most one per cell, preferring the largest fractional remainders (ties by
  lower participant id, then lower payer id); when the greedy pass cannot place a unit, finish
  with augmenting paths (max-flow over row → cell → column with capacity 1) so a solution is
  always found, deterministically. Drop the diagonal (p = q). Edges between the same pair in the
  same currency net against each other. With one payer this equals the plain shares.
- **Group debts**: if `simplify_debts` is on, run greedy minimum cash flow on the members' nets
  per currency (repeatedly pair the largest debtor with the largest creditor; ties by lower
  person id). If off, use the netted pairwise edges of the group's entries.
- **Friend balance** between me and F, per currency = Σ over shared groups of the group debts
  between me and F + netted pairwise edges of direct entries between us. Positive means F owes me.
- **Overall** for me = Σ friend balances per currency (equals Σ of my nets).

These definitions make the friend view, group view and dashboard agree.

## Currency conversions (`internal/domain/conversion`)

A conversion is a recorded, undoable action that moves a scope's balances into one currency. Two
scopes: a group (every member's net in that group) and a direct friendship (`person_id`, the direct
balance with that friend alone: group entries excluded, and of a group-less expense that names more
people only the edges between the two of them). `Plan` reads a scope the way the balance view
does: a simplified group's settle-up debts, another group's netted pairwise expense edges, and the
netted direct edges between the friendship's two people. A conversion therefore never moves a
balance either of them holds with a third person. Those debts, the target currency and the FX
gateway's rates (base = each converted currency, quoted into the target) drive the plan:

- For every converted currency c (any currency with a debt other than the target), one zero-sum
  entry in c per pairwise debt: the person who owes pays the amount and the person who is owed takes
  it, so the entry reverses that debt. A conversion therefore leaves no pairwise debt behind in a
  source currency, in the group balances, in the friend balances that come from the group and in
  settle-up, whether the group simplifies debts or keeps every pair.
- One entry in the target: every person's exact converted value (`net × rate`, in target minor
  units) is rounded half away from zero, then single minor units move so the entry is zero-sum
  again: units leave the most over-rounded people first and reach the most under-rounded people
  first, ties to the lower person id. If every converted value rounds to zero the entry is skipped.
- Every person in the scope with a non-zero converted-currency net appears once with every balance
  they held before the conversion (`from`): their net in each converted currency, then their
  existing balance in the target currency last, when it is not zero. Their resulting balance in
  the target currency (`to`) is that existing target balance plus the converted parts of `from`
  at the rates, so the parts of `from` add up to `to`.

The write reads the scope's balances and plans inside one transaction that holds an advisory lock on
the scope (the group id, or the two people of a friendship, in either order), so two conversions of
one scope cannot both move the same balances. A request carries no preview, so the write always
plans from the read it locked; a second conversion of an already settled scope finds nothing to
convert (422). Undo and restore take the same lock.

Stored as ledger entries of `kind = 'conversion'` (one row per entry) in the `expenses` table,
linked by `conversion_id` to a `currency_conversions` row: id, group or the person pair, target
currency, the decimal quotes used, the quote date, the `legs` snapshot, the `primary_expense_id`
lists show, creator and timestamps (`deleted_at` for undo). Like payments, conversion rows affect
balances but are not spending: `GET /v1/insights`, `GET /v1/groups/{id}/totals` and the CSV export
leave them out of cost and spending figures.

## Categories (`internal/domain/category`)

Fixed list, each with `id`, `label`, `section` (section id), `section_label`, `icon` (lucide icon name). Section ids: `food`, `home`, `transport`, `travel`, `life`, `entertainment`, `other`.

- Food & drink: `dining` (utensils), `groceries` (shopping-basket), `drinks` (wine), `coffee` (coffee)
- Home: `rent` (house), `utilities` (plug), `internet` (wifi), `household` (spray-can), `furniture` (sofa), `maintenance` (wrench), `pets` (paw-print)
- Transport: `fuel` (fuel), `parking` (square-parking), `taxi` (car-taxi-front), `transit` (train-front), `flights` (plane), `car` (car)
- Travel: `lodging` (bed-double), `activities` (ticket)
- Life: `medical` (stethoscope), `insurance` (shield), `clothing` (shirt), `gifts` (gift), `education` (graduation-cap), `childcare` (baby), `subscriptions` (repeat)
- Entertainment: `entertainment` (clapperboard), `games` (gamepad-2), `sports` (dumbbell), `music` (music)
- Other: `general` (receipt), `payment` (hand-coins, payments only). An expense (kind `expense`)
  with category `payment` is refused with 422 naming the rule; `payment` is never guessed

`Guess(description string) ID` maps keywords (case-insensitive, word match) to a category,
for example uber/lyft/taxi→taxi, airbnb/hotel/hostel→lodging, costco/groceries/supermarket→groceries,
netflix/spotify→subscriptions, pizza/dinner/lunch/restaurant/sushi→dining, beer/bar/wine→drinks,
gas/petrol/fuel→fuel, rent→rent, hydro/electric/water bill→utilities. Unknown → `general`.

## Activity kinds (`internal/domain/activity`)

`expense_created`, `expense_updated`, `expense_deleted`, `expense_restored`, `comment_added`,
`payment_recorded`, `payment_updated`, `currency_converted`, `conversion_deleted`,
`conversion_restored`, `group_created`, `group_updated`, `member_added`, `member_removed`,
`member_joined`, `placeholder_claimed`, `reminder_sent`, `item_claimed`, `item_unclaimed`.

Payload (one Go struct, all fields optional, stored as JSONB):
`expense_description`, `total_minor`, `currency`, `changed_fields []string`, `comment_body`,
`subject_person_id`, `group_name`, `item_name`. For `item_claimed` and `item_unclaimed`,
`subject_person_id` is the person who now has (or no longer has) the line, `item_name` is the
line's name, and `total_minor`/`currency` are the line's amount. The subject's name is never stored: the feed reads it from
`users` by id, so a renamed or deleted person always renders as they are now. A claim moves the
activities that named the placeholder to the person who claimed it.

Recipients: for expense/payment/comment kinds, the union of payers and participants before and
after the change, plus all current group members for group expenses. For group kinds, current
group members. For `currency_converted`, `conversion_deleted` and `conversion_restored`, everyone
whose balance the conversion changed; their `expense_id` is the conversion's primary ledger row
and their payload carries the target `currency` (with the converted `total_minor` moved into it for
`currency_converted`). For reminders, the reminded person. For `item_claimed` and `item_unclaimed`, the expense's payers
and the subject person, never the rest of the group, so claims at the table do not light up every
member's badge. The actor is a recipient with
`read_at` set.
`via_agent` is true when the request authenticated with an OAuth access token (see "Agent
authorization (OAuth 2.1)").

## Product analytics, errors, logs and replay

Telemetry is controlled by the connected server, never by a key shipped in code, a build,
a workflow or an example, and never with a fallback to the official instance. A fresh
install has no external destinations: it sends nothing until its operator configures one.
Each installation supplies its own destination through the settings below. A client uses
only the active origin, stops reporting before switching servers, discards the previous
server's queues and identities, and requires fresh discovery from the new origin before
it starts again. If discovery fails or the settings are missing, the client fails closed
and sends nothing. An operator can choose a PostHog-compatible endpoint, any OTLP/HTTP
log collector, both or neither, and the two gates below are independent: events and errors
follow `TELEMETRY_PROVIDER`, while operational logs follow `TELEMETRY_LOGS` on their own.
Alternative providers consume the same safe events and failures as OTLP log records through
`observability.Signal`. Native session replay needs a compatible (PostHog) recorder; an
arbitrary SDK payload is never forwarded to an unknown protocol.

Configuration (`config.Config`, resolved in `Load`):

- `POSTHOG_PROJECT_TOKEN` and `POSTHOG_HOST` stay the public PostHog ingest key and base
  URL (host default `https://us.i.posthog.com`). The token can only ingest, never read.
  An active PostHog provider (events, errors or replay on) requires a project token.
  `POSTHOG_HOST` must then be an absolute HTTPS public URL, with HTTP allowed only on
  loopback, and no embedded credentials, query, fragment or whitespace; a URL with
  credentials or a query is rejected at startup, and validation errors name the setting
  only, never its value. When PostHog is inactive its host is never exposed in discovery.
  A known personal PostHog key format (`phx_...`, in any case or with whitespace
  variants) in the project-token setting is rejected before startup and is omitted from
  discovery even for a directly constructed config, with errors that never echo the token;
  public project keys from PostHog-compatible providers are unaffected.
- `TELEMETRY_PROVIDER` is `off`, `posthog` or `otlp`, for events and errors. It defaults to
  `posthog` only when a project token is set (backwards compatibility), otherwise `off`.
- `TELEMETRY_EVENTS` and `TELEMETRY_ERRORS` independently default true with a provider. With
  the provider off both are off. `Config.AnalyticsConfigured()` means events or errors active.
- `TELEMETRY_LOGS` defaults false and enables operational OTLP logs independently of the
  provider. An explicit `OTEL_EXPORTER_OTLP_LOGS_ENDPOINT` is required for these logs and
  for the `otlp` provider, and must be an absolute HTTP(S) URL with no embedded
  credentials, fragment or whitespace (again, errors never echo the value);
  `OTEL_EXPORTER_OTLP_LOGS_HEADERS` is standard, server-only, and never appears in
  discovery. The existing `OTEL_ENABLED` switch for traces and metrics is
  independent and unchanged.
- `TELEMETRY_REPLAY_RATE` defaults 0, is a fraction 0..1, and is PostHog only.
  `TELEMETRY_ENVIRONMENT` defaults `local`; `TELEMETRY_RELEASE` defaults `unknown`
  (deployments set it to the image SHA).

A report names a person only by their internal person id and carries no email address,
name, amount, currency, note, receipt, free text or other business data. The whole server
product event list, each recorded only at its successful transition and only when the
events gate is on:

| Event | Recorded when | Properties |
| --- | --- | --- |
| `signed_up` | a sign-in creates a person (not a returning person, a claimed placeholder or a local bypass sign-in) | `provider` (`google`, `apple`, `email`) |
| `sign_in_completed` | a sign-in completes (a local bypass sign-in and the App Review sign-in do not count) | `provider` as applicable |
| `group_created` | a group is created over REST or MCP | `kind` |
| `group_joined` | a person freshly joins a group through an invite or claims a placeholder into it (a returning member does not count) | none beyond the tracked person |
| `invite_created` | a group invite is created or rotated, including the invite created with a new group | none beyond the tracked person |
| `invite_accepted` | a group invite is accepted | none beyond the tracked person |
| `expense_added` | an expense is added over REST or MCP | `in_group`, `split_method` |
| `expense_edited` | an expense is edited | `in_group`, `split_method` as applicable |
| `expense_deleted` | an expense is deleted | `in_group`, `split_method` as applicable |
| `settle_up_recorded` | a payment is recorded over REST or MCP | none |
| `receipt_uploaded` | a receipt upload succeeds | none beyond the tracked person |

Clients additionally report four product events through the relay below, only when the
events gate is on: `onboarding_completed`, `settle_up_started`,
`expense_submission_failed` and `receipt_upload_failed`.

Unexpected server errors are reported as exceptions carrying a stable error class
(`internal_error` for the generic 500 path, `panic` for a panic the recovery middleware
caught) against the API server's own id `chipin-server` on PostHog (the web app's
server-side rendering reports its exceptions under the distinct id `chipin-web`, so the
two are never conflated), or as an OTLP error signal
named `internal_error`/`panic` on the `otlp` provider, only when the errors gate is on.
Client-side `unexpected_error` reports reach only the OTLP error path (below); on PostHog
the clients and the web server-side rendering instead send sanitized SDK exceptions
directly, never a raw forwarded exception or console output. Only the internal person id,
fixed event names, platform, service, environment, release, request id, method, route
template, status, duration, severity, stable error class and sanitized stack frames may
accompany a diagnostic: never free text, dynamic paths, URLs, query strings, bodies,
credentials, names, financial data or images. JSON stdout and bounded asynchronous export
stay. Ordinary successful traffic is sampled to control volume; slow requests
(>= 1000ms), failures and worker warnings are retained. Feature flags stay dormant until
there is a feature to gate.

Both clients identify with the internal person id after sign-in and reset on sign-out.
Analytics is never used for advertising, never shared with a data broker and never linked
to an advertising id; the privacy policy at `/privacy` and `docs/store-privacy.md` say the
same. Dashboards and alerts for health, growth, errors, failures and latency are operator
setup over these signals, with no automatic spend; source-map uploads and provisioning use
explicit operator credentials only and never publish maps with public assets.

### Session replay

Both clients offer a Settings switch for masked session replay only when `/v1/server`
advertises a non-zero `replay_rate` for the PostHog provider. It defaults off and needs
explicit consent scoped to the server, the account and the device, after an explanation of
the destination, the sampling and how to revoke it. Recording stops on opt-out, sign-out,
a server change or entering a sensitive screen; it samples once per session and never
exceeds the operator's rate. It is restricted to demonstrably safe signed-in screens with
text, inputs and images masked, network payloads, console capture, third-party plugins
and automatic interaction analytics disabled, and it excludes authentication, invite and
claim, receipt and editor flows. Where masking or isolation cannot be verified it fails
closed. On mobile, native replay additionally requires a build with
`EXPO_PUBLIC_CHIPIN_VERIFIED_NATIVE_REPLAY=true`, set only after native masking and
screen transitions have been verified against a test collector; until then the native
recorder and its consent control stay off in standard builds. The privacy and store
disclosures are updated before any rollout enables it.

### Telemetry relay (`POST /v1/telemetry`)

Clients never talk to a collector directly for these reports (except the PostHog SDK paths
above); they relay small diagnostics through their own server:

- `POST /v1/telemetry` (a signed-in **session**; agent tokens are refused) accepts a small
  bounded JSON body and answers `204`. Required: `platform` (`web`, `web_server`, `ios`,
  `android`) and `event` (operational: `api_failed`, `network_failed`, `upload_failed`,
  `auth_failed`, `slow_request`; `unexpected_error`; product: `onboarding_completed`,
  `settle_up_started`, `expense_submission_failed`, `receipt_upload_failed`). Optional:
  `status` (100..599), `duration_ms` (0..600000) and `request_id` (a UUID). Anything else
  (an unknown platform or event, an out-of-range value, a non-UUID `request_id`, a body
  over the bound, or a client-supplied identity) is refused or ignored: the server uses
  the session principal's person id, never a client-supplied one, and records only the
  fixed names and validated numbers above. Gates are enforced server-side, volume per
  person is limited, excess reports are dropped, and the relay never reports itself (no
  recursive retries).
- Routing: when logs are enabled, the operational events are logged as a `slog` warning
  `client diagnostic` with `platform`, `event`, `status`, `duration_ms`, `request_id` and
  `user_id` attributes. When events are enabled, the four product events go through the
  same telemetry gateway as server events (`domainanalytics.Record` into the gateway,
  which routes to PostHog or an OTLP `event` signal); the handler itself does no provider
  switching. `unexpected_error` is reported only through the gateway's separate client
  error capability, and only on the `otlp` provider with errors enabled, as an OTLP
  `error` signal named `unexpected_error` carrying the person id, platform and any
  validated status/duration; on PostHog it is dropped here because the clients send
  sanitized SDK exceptions themselves. `auth_failed` is best effort and session-only: a
  401 can invalidate the very session a client would report through, so the server's own
  retained 401 status is authoritative for auth-failure counts, and a client
  `auth_failed` report is never required for an auth failure to be counted.
- Correlation: the server issues an `X-Request-ID` UUID on all API responses, and the web
  app preserves it, so a client diagnostic's `request_id` joins the server's own logs.

## REST API

Auth and agent authorization:
`GET /healthz`, `GET /v1/auth/google/start`, `GET /v1/auth/google/callback`,
`GET /v1/auth/apple/start`, `POST /v1/auth/apple/callback`, `POST /v1/auth/apple/mobile`,
`POST /v1/auth/email/start`, `POST /v1/auth/email/verify`, `POST /v1/auth/logout`, and the OAuth 2.1 routes under
"Agent authorization (OAuth 2.1)" (`/.well-known/oauth-*`, `/auth.md`, `/oauth2/*`, `/v1/oauth/*`).

### Server information

- `GET /v1/server` (public, no auth, `Cache-Control: no-store` so discovery settings are
  never served stale) →
  `{ "service": "chipin", "api_version": 1, "signup_mode": "open" | "invited",
  "auth_providers": ["google"], "analytics": { "posthog_token", "posthog_host" } | null,
  "telemetry": { "provider", "events", "errors", "logs", "replay_rate", "environment",
  "release", "posthog_token", "posthog_host" } }`.
  `telemetry` is always present with every field: the resolved provider and gates, the
  replay sampling rate, the environment and release, and the public PostHog destination in
  `posthog_token`/`posthog_host` only when the active PostHog provider actually needs it
  and the host passes the validation above (empty strings otherwise, so a raw unsafe host
  is never exposed). No collector address, header or private key ever appears here.
  Updated clients use `telemetry` exclusively and fail closed (send nothing) when discovery
  fails or the settings are missing; the web and mobile discovery mirrors it unchanged.
  A client calls it before it trusts an address: a 200 whose
  body parses with `service` `chipin` is a ChipIn server (a captive portal or a proxy also
  answers 200, so the body decides), an `api_version` below the client's minimum means the
  server is too old for it, and `signup_mode` says before sign-in whether a new account can be
  created there. `analytics` is the legacy PostHog destination, advertised only when both
events and errors use PostHog, and `null` otherwise; a legacy client then starts nothing
(see "Product analytics, errors, logs and replay"). `api_version` is an integer that moves only when a client written for the
  previous version can no longer work; a client accepts a server that reports a newer one.
  `auth_providers` lists the sign-in methods the server offers, in this order: `google` when
  `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` are set, `apple` when the server can run Sign in
  with Apple — its credentials present and its key usable — and `email` when it can send mail.
  Setting only one of the two Google settings refuses the start, and so does a server that would
  offer none of the three, because nobody could sign in to it; the local auth bypass
  (`LOCAL_AUTH_BYPASS=true`) lifts that rule, because it signs every request in. A client shows a provider's control
  only when the list names it and ignores a name it does not know, so a server may add a provider
  without breaking a client that predates it. Without Google the Google routes
  (`/v1/auth/google/*`) answer 404 `not_found`.

`Person` shape used everywhere:
`{ "id", "name", "email" (nullable), "avatar_url", "is_placeholder", "is_deleted" }`.
`is_placeholder` is false for a deleted person, so `is_deleted` is the only signal that a person
is gone.
`Money` shape: `{ "currency": "USD", "amount_minor": 1234 }`.

Errors carry a stable machine-readable `key` and a `detail`; clients switch on `key`, never
parse `detail`. An error with a known recovery also carries `recovery`, shown after `detail`. A 409 `balance_not_settled` or `group_not_archived` is the exception in wording: its `detail` is a
human sentence naming the unsettled balance or the step to take first, starting with a capital
letter and ending with a full stop.

### Sign in with Apple

Every identity token is verified against Apple's published keys (RS256, refetched when it names
an unknown key), the issuer `https://appleid.apple.com`, the audience (the Services ID for web,
the bundle ID for the app), the expiry and the nonce of that sign-in: the web flow binds its
nonce to the OAuth state it stores, and the app hashes the nonce it keeps with SHA-256 the way
Apple requires. A refusal redirects to the web sign-in page with `error=apple_auth_failed`, or
`error=signup_closed` when the server is invite-only.

- `GET /v1/auth/apple/start?web_state=&invite=` → 302 to Apple with
  `response_mode=form_post` and `scope=name email`.
- `POST /v1/auth/apple/callback` (Apple's `application/x-www-form-urlencoded` post) →
  303 to the web sign-in page with `state` and `sessionToken`, or `error`.
- `POST /v1/auth/apple/mobile` `{ identity_token, authorization_code, nonce, name? }` →
  `{ session_token }`. The iOS app sends the raw nonce and the name Apple gave on the first
  authorization only. This is the app's equivalent of the Google mobile handoff: the session is
  the same kind of session.

Android has no Apple sheet, so the app takes the browser handoff Google uses with
`provider=apple`: the web app's `/auth/mobile/start` forwards to `/v1/auth/apple/start` with
the same PKCE challenge, app state and invite, and the sealed code comes back to the app the
same way as for Google. Old app builds send no provider and get Google.

The authorization code is exchanged for a refresh token at sign-in and stored with the identity.
Deleting a person's account queues those tokens in the same transaction, then revokes them at
Apple (`/auth/revoke`); the API retries failures for up to seven days, so an Apple outage never
blocks the deletion and a token is not lost with the identity row.

### Email sign-in

A person signs in by proving an address: the server mails a six-digit **sign-in code** to it and
the person types the code back. The server sends mail over SMTP only, so any mail provider or a
relay of the operator's own works. Email sign-in exists only when the server sets `SMTP_HOST`:
without it `auth_providers` has no `email`, every route in this section answers 404 `not_found`,
and the Settings routes under "Sign-in methods" answer 403 `not_available` as for any provider the
server does not offer.

| Setting | Meaning |
| --- | --- |
| `SMTP_HOST` | the SMTP server; setting it turns email sign-in on |
| `SMTP_PORT` | default `587` |
| `SMTP_TLS` | `tls` (TLS from the first byte), `starttls` (upgrade, refused when the server does not offer it) or `none` (plain, for a relay on a private network or a local mail catcher); default `tls` on port 465 and `starttls` on any other port |
| `SMTP_USERNAME`, `SMTP_PASSWORD` | set both or neither; with neither the API sends without SMTP AUTH |
| `EMAIL_FROM` | the sender, a bare address or `Name <address>`; required with `SMTP_HOST` |

With `SMTP_HOST` set, a missing or malformed `EMAIL_FROM`, an unknown `SMTP_TLS`, a port outside
1–65535 or only one of the two credentials makes the API refuse to start. Nothing is checked
against the SMTP server at start, so a server that is down only fails the sends.

- `POST /v1/auth/email/start` `{ email }` → 204. The address is normalized the way every email
  is (trimmed, lower case); an address that is not one bare mailbox (`name@domain`, with no
  display name and no list) is 422 `invalid_email`, before any rate limit counts it. It issues a
  new code for the address, which replaces any earlier code for it, and mails it. The answer is the same whether
  or not the address belongs to anyone or may sign up, so the route says nothing about who is on
  the server.
- `POST /v1/auth/email/verify` `{ email, code, invite? }` → `{ session_token }`, the same kind of
  session the other sign-ins return. The code is compared after removing spaces and hyphens.
  A correct code is spent, and the sign-in then follows the linking rule and `SIGNUP_MODE` with
  the identity `(provider "email", subject <the address>)`, whose address is verified and
  authoritative. `invite` is the group invite the person followed, as on the other sign-ins.
  Refused sign-up is 403 `signup_closed`, given only after a correct code, so it never tells a
  stranger which addresses are known.

Codes:

- Six digits from a cryptographic random source, leading zeros kept. A code lives ten minutes,
  is good for one use, and only its SHA-256 is stored, in Redis, under a key derived from the
  SHA-256 of the address rather than the address itself.
- A wrong code is 401 `invalid_code`. The fifth wrong code for one issued code deletes it, and
  that answer and every later one is 410 `code_expired`, as is a code that expired, was spent
  or was replaced. A new code starts the count again.
- Sending is limited, and a limit refuses with 429 `too_many_attempts` and mails nothing: one code
  per address per 60 seconds, five per address per hour, and 200 per server per hour (all codes,
  for any purpose). The counts live in Redis, and a Redis failure refuses with 500 rather than
  letting a request through.
- If the mail cannot be handed to the SMTP server (refused, timed out after 10 seconds, or
  any other failure before the server accepts the message), the new code is deleted and the answer is 503 `email_unavailable`; the
  failure is logged without the code. These routes never log their request bodies or a code.

The mail has the subject "`<code>` is your ChipIn code" and a plain-text and an HTML part with the
same words: "Your ChipIn code is `<code>`. It expires in 10 minutes. If you did not ask for it, you
can ignore this email." The HTML part shows the code large, in a monospace face, with no images,
links or tracking.

| Answer | Meaning |
| --- | --- |
| 422 `invalid_email` | the address is not a valid email address |
| 401 `invalid_code` | the code is wrong; the issued code is still alive |
| 410 `code_expired` | no live code: expired, spent, replaced, or five wrong tries |
| 429 `too_many_attempts` | a send limit is reached |
| 503 `email_unavailable` | the mail could not be sent |
| 403 `signup_closed` | correct code, but this server is invite-only and the person may not sign up |

### App Review sign-in

The App Review account is one person a store reviewer signs in to through email sign-in with a
fixed code, so a reviewer can open the app without a Google or Apple account and without reading
mail. It exists only when the server sets both `REVIEW_ACCOUNT_EMAIL` and `REVIEW_ACCOUNT_CODE`
(exactly six digits) and email sign-in is on: with neither nothing changes; with one, a malformed
address, a code that is not six digits, or no `SMTP_HOST`, the API refuses to start. It is not a
provider: `auth_providers` never names it.

- `POST /v1/auth/email/start` with the review address (compared after trimming and lowercasing)
  answers 204 as for any address, but issues no code, sends no mail and counts toward no send
  limit.
- `POST /v1/auth/email/verify` with the review address checks the code against
  `REVIEW_ACCOUNT_CODE` in constant time instead of against Redis. A match is a session for the
  identity `(provider "review", subject "app-review")`, never for whoever owns the address: it
  creates no person. The email sign-in routes reserve the review address, so it never gets a mailed
  code; a Google or Apple sign-in with the same address finds its own person. If another person
  owns the address, or the review person is deleted, the sign-in is refused as a wrong code; seeding re-creates the person. `signup_closed` never applies to it.
- The code is compared after removing spaces and hyphens, as for any address. A wrong code is
  401 `invalid_code`. An ordinary address with no live code answers 410 instead, so a caller can
  tell the review address apart; pick an address that is hard to guess. Ten wrong codes inside
  fifteen minutes close the review sign-in for the whole server with 429 `too_many_attempts`; the
  window starts again with the first failure after it passes. The counter lives in Redis, and a
  Redis failure refuses the sign-in (500) rather than letting it through.

### Me

- `GET /v1/me` → `Person` + `default_currency` + `needs_onboarding`.
  `needs_onboarding` is true while the person has not finished the first-run flow, and false
  once they have: it comes from `users.onboarded_at`, the moment the flow was finished. The
  column is nullable with no default, and migration `00007` backfills it for every person who
  already had a sign-in identity, so the flow only ever shows for a person new to the server.
  A person is never blocked anywhere by it: every endpoint answers as it does for a finished
  person, and a client decides for itself whether to show the flow. The local development seed
  and the App Review account are created finished.
- `PATCH /v1/me` `{ name?, default_currency? }`. The first-run flow saves the name and currency
  here, so a client needs no onboarding-specific write for them.
- `POST /v1/me/onboarding/complete` → 204. Marks the flow finished and answers 204 again on a
  second call: the first completion's timestamp is kept, so the flag cannot flip back. A session
  or an OAuth access token may call it, like `PATCH /v1/me`; a deleted or unknown person gets 401
  `invalid_session`.
- `DELETE /v1/me` `{ confirm: "DELETE" }` → 204. Deletes the signed-in person's account as
  described under Deleted persons. Browser session only: an OAuth access token gets 403
  `session_required`, and any body without `confirm: "DELETE"` gets 422 `invalid_confirm`. The web
  app clears its session cookie and the mobile app clears its stored token after the 204. There is
  no rate limit.

### Sign-in methods

A person who signed in with one provider adds another from Settings, and takes one away while
another remains. Every route here needs a browser session: an OAuth access token gets 403
`session_required`, because these change how the account is taken over. The App Review person gets
403 `not_available` on all of them, and the review identity is never a method.

`SignInMethod`: `{ provider, connected, email (nullable), is_private_email }`. The list names one
row per provider the server offers (`auth_providers`) in that order, so a
provider a server does not have appears nowhere. `email` is the address that provider proved and is
absent until connected; `is_private_email` marks Apple's Hide My Email address, which a client shows
as hidden rather than as the relay address.

- `GET /v1/me/sign-in-methods` → `{ methods: [SignInMethod] }`.
- `POST /v1/me/sign-in-methods/{provider}/connect` `{ redirect_uri?, state? }` → `{ start_url }`.
  Creates a single-use connect intent for the signed-in person and provider in Redis for ten
  minutes, then answers the provider's authorization URL bound to that intent. `redirect_uri` is the
  app handoff: a `chipin:` URI (and, outside production, an Expo Go `exp:` one) that receives the
  result and the app `state` when the browser comes back; without it the result goes to the web
  app's `/app/settings`. Any other redirect is 422 `invalid_request`. 403 `not_available` for a
  provider the server does not offer. Email connects with a code, not a browser, so `email` here
  is 422 `invalid_request`.
- `POST /v1/me/sign-in-methods/connect/finish` `{ code }` → 204. Redeems the one-time code a finished
  browser connect left for this person and adds the held identity. Only the person the connect was
  started for may redeem it; anyone else spends the code and gets 403 `connect_mismatch` with
  nothing added. A code that is expired or already spent is 410 `connect_expired`.
- `POST /v1/me/sign-in-methods/apple/mobile` `{ identity_token, authorization_code, nonce }` → 204.
  The iOS app's own Apple sheet: the credential is verified exactly as `POST /v1/auth/apple/mobile`
  verifies one (audience, nonce, issuer, expiry) and added to the signed-in person. A rejected
  credential is 422 `invalid_credentials` and changes nothing: it says the sheet's answer was bad,
  not that the session ended, so the app keeps the person signed in and offers a retry. Google and
  Android Apple connect through the browser.
- `POST /v1/me/sign-in-methods/email/start` `{ email }` → 204. Mails a sign-in code to the
  address, exactly as `POST /v1/auth/email/start` does: the same code store (one live code per
  address, whichever route issued it), the same limits and the same answers. It is refused with
  409 `already_connected` before anything is mailed when the person already has an email identity.
- `POST /v1/me/sign-in-methods/email/verify` `{ email, code }` → 204. Checks the code exactly as
  `POST /v1/auth/email/verify` does, except that a wrong code is 422 `invalid_code` (a 401 on a
  signed-in route means the session ended), spends it, and adds the
  identity `(email, <the address>)` to the signed-in person, nothing else: the person's own email,
  name and placeholders are untouched. 409 `identity_in_use` when another person holds that email
  identity (the code is spent), 409 `already_connected` when this person already has one.
- `DELETE /v1/me/sign-in-methods/{provider}` → 204. Refused while it is the person's only Google,
  Apple or email identity (409 `last_sign_in_method`), because they could not sign in again; existing
  sessions keep working. A provider a person disconnected is not linked back by the address its
  identity proved: a later sign-in with that provider starts fresh or is refused by the sign-up
  policy, and only a deliberate connect from Settings adds it to the person again. Disconnecting
  Apple queues its refresh token in `apple_token_revocations` in the same transaction, so the
  worker revokes it. Disconnecting Google or email revokes nothing.

A connect link is worth nothing to whoever it is forwarded to, because the browser callback cannot
prove who is signed in. The callback finishes the flow its OAuth state names: a callback without a
live intent (expired, used, or another provider's) consumes nothing and returns
`connect=connect_expired`, and a state this server never issued connects nothing and lands on the
sign-in failure page. It verifies the provider's proof (Apple's nonce, issuer, audience and expiry
are unchanged from sign-in), holds the identity in Redis under a random one-time code for five
minutes, and adds nothing yet. It writes `connect_code` (not the intent id) and, for an app, the
app `state` to the web app's `/app/settings` on the web app's own origin (`PUBLIC_APP_ORIGIN`, or
the sign-in redirect's origin when that is unset) or to the app's own redirect. Apple's web callback is a
cross-site form POST, so the callback must not expect a session cookie; the redeem call carries the
session and decides the person.

A client that comes back with `connect_code` redeems it from the signed-in session and then shows
the result: `Connected. You can sign in with it now.`, or one of the refusals below. The same
identity on the same person is a success that changes nothing.

| Answer | Meaning |
| --- | --- |
| 409 `identity_in_use` | the provider identity already belongs to another person |
| 409 `already_connected` | the person already signs in with that provider |
| 409 `last_sign_in_method` | disconnecting it would leave no Google, Apple or email identity |
| 422 `invalid_credentials` | the app's own Apple sheet returned a credential Apple rejected |
| 422 `invalid_code`, 410 `code_expired` | an email connect's code is wrong, or expired as in "Email sign-in" |
| 403 `connect_mismatch` | the code was issued for a different person; the code is spent |
| 410 `connect_expired` | the connect intent or the code expired, or the code was already used |
| 403 `not_available` | the App Review person, or a provider this server does not offer |

### People and friends

- `GET /v1/people?q=` → people I know (friends and current co-members) matching name or email,
  for pickers. Max 20.
- `GET /v1/friends` → `{ friends: [Person] }` sorted by name.
- `POST /v1/friends` `{ name, email? }` → `Person`. Existing person with that email → befriend
  them. Otherwise create a placeholder (`created_by_user_id` = me).
- `DELETE /v1/friends/{person_id}` → 409 `balance_not_settled` when a balance remains.
- `PATCH /v1/people/{person_id}` `{ name?, email? }` → only for placeholders I know. 409 when the
  email belongs to another person.

### Groups

`Group`: `{ id, name, kind, default_currency, simplify_debts, archived_at, created_at,
members: [GroupMember], invite_url }`. `GroupMember`: `Person` + `default_weight`
(nullable, the member's effective weight: null in an equal-split group and for a deleted
member, otherwise the stored weight or, when none is stored, the smallest live weight). A
person added to a group or joining by invite starts with the smallest live weight in a
weighted group, and no weight in an equal-split group. `invite_url` is a
`/join/<token>` path when `PUBLIC_APP_ORIGIN` is empty, so clients make it
absolute against their own origin before copying or sharing.

- `GET /v1/groups?include_archived=false` → `{ groups: [Group] }`, most recently active first
  (latest expense date, else created_at).
- `POST /v1/groups` `{ name, kind, default_currency, members: [{ person_id } | { name, email? }] }`.
  The creator is always a member. New people become placeholders and friends.
- `GET /v1/groups/{id}`, `PATCH /v1/groups/{id}` `{ name?, kind?, default_currency?,
  simplify_debts?, default_weights?: [{ person_id, weight }] | [] }` (empty list = equal; a
  non-empty list must include every live member, a deleted member may be listed or left out,
  and a deleted member left out has its stored weight cleared).
- `DELETE /v1/groups/{id}` → only an archived group can be deleted. An active group answers 409
  `group_not_archived` (detail "Archive this group before you delete it."); an archived group
  answers 409 `balance_not_settled` unless all zero.
- `POST /v1/groups/{id}/archive`, `POST /v1/groups/{id}/unarchive`. Archiving only hides a
  group from the default group lists; its expenses and balances keep working and new expenses
  can still be added.
- `POST /v1/groups/{id}/members` `{ person_id } | { name, email? }` → `GroupMember`.
- `DELETE /v1/groups/{id}/members/{person_id}` → 409 `balance_not_settled`. Me = leave.
- `POST /v1/groups/{id}/invite/rotate` → new `invite_url`.
- `GET /v1/invites/{token}` → `{ group: { id, name, kind, member_count }, claimable: [Person] }`
  (name-only placeholders in the group). Requires sign-in.
- `POST /v1/invites/{token}/accept` `{ claim_person_id? }` → `Group`. Claiming merges the
  placeholder into me: every row that references the placeholder now references me, then the
  placeholder row is deleted, in one transaction. Recorded conversions move too: one between the
  placeholder and someone else belongs to me afterwards (its `legs` snapshot names me), and one
  between the placeholder and me is dropped, because the merge leaves it moving nothing between one
  person and themselves. Already a member → returns the group. A sign-in that claims a placeholder
  by email updates that row in place, so the person id and every conversion stay as they are.

### Shared text moderation

ChipIn masks a small English list of profanity, slurs, and clear insults on writes. It
matches whole words case-insensitively, replaces each matched letter with an asterisk, and
preserves punctuation, Unicode text, and words that merely contain a match. Because matching
is whole-word, the list names each common inflected form. It leaves out words whose main
meaning is everyday or an identity, such as *fag*, *hoe*, *butt*, and *queer*, and keeps a
word whose main meaning is a slur even when it has a rarer everyday use, such as *faggots*
the food. The dictionary lives in `api/internal/domain/moderation/filter.go`. Add new terms
there and test representative names and product labels before expanding it.

| Shared text | Where masking happens |
| --- | --- |
| Expense description, expense and payment notes, item names | Expense and payment services for REST and MCP writes, including MCP receipt-derived items. New recurring instances apply the same policy when copying their template. |
| Comment body | Expense comment service before writing the comment and its activity. |
| Group name | Group service on create and rename. |
| Profile and placeholder display names | Auth service on profile update and first sign-in, People service for friend and placeholder writes, and Group service when adding a new placeholder. |
| Imported expense description, new placeholder names and filename shown in activity | CSV import service after parsing and mapping the original columns. |
| Agent display name | OAuth service on dynamic registration or when caching external client metadata. |

Successful REST writes with changes return an optional `Chipin-Masked-Fields`
header containing comma-separated field keys. Web and mobile explain which
saved fields changed. MCP tools report masked fields alongside their saved
results. Failed writes and previews do not emit a saved-text notice. Existing
records and historical activity are left as stored. Expense edits preserve
unchanged legacy text. Structured values, including IDs, currencies, amounts,
email addresses, credentials, URLs and uploaded file bytes, keep their own
validation and storage behavior. New activity and notifications use the masked
text from the save.

### Reports

A report tells the server's operator about content or a person that breaks the terms. Reports are
stored for the operator, who handles them by hand (`deploy/README.md`, "Reports"); nobody else
sees them, and the reported person is never told.

- `POST /v1/reports` `{ kind, target_id, reason, details? }` → 201 `{ id, created_at }`.
  - `kind`: `comment` (a live comment on an expense the caller can see), `expense` (an expense or
    payment the caller can see, deleted ones included: its description, notes, item names and
    receipt), `person` (a person the caller knows: a friend or a current co-member, whatever
    blocks there are; not a deleted person), `group` (a group the caller is a current member of).
  - `reason`: `spam`, `harassment`, `hate`, `sexual`, `violence` or `other`.
  - `details`: optional, at most 1000 characters (runes) after trimming; empty is the same as left
    out. It is stored as written (no masking), because the operator needs the reporter's words.
  - A target the caller cannot see, or that does not exist, answers 404. Reporting the caller's
    own comment or the caller themselves answers 422 `cannot_report_self`; a `person` report on
    the caller answers that before any lookup.
- The server stores `content_reports`: reporter, kind, target id, the reported person (the comment
  author; the person; nobody for an expense or a group), reason, details, a snapshot of the
  reported text at that moment (comment body; expense description, notes and item names, plus
  whether it has a receipt; person name and email; group name), `created_at` and a nullable
  `resolved_at` the operator sets.
- After the report commits, when `REPORT_WEBHOOK_URL` is set (http or https, checked at
  startup), the server posts JSON to it in the background with a 5 second timeout:
  `{ "text": <summary>, "content": <summary>, "report": { id, kind, reason, target_id,
  reporter_id, reported_person_id, created_at } }`. `text` (Slack) and `content` (Discord) carry the
  same summary: `New ChipIn report <id>: <kind>, <reason>.` followed by the snapshot and the
  details, each cut to 500 characters. The summary pings nobody: Discord gets
  `"allowed_mentions": { "parse": [] }`, and `&`, `<` and `>` in the snapshot and details are
  escaped for Slack. The post does not follow redirects. A failed post is logged at warn with the
  cause but never the URL (Slack and Discord keep their secret in it), and not retried; the
  stored report is the record. Every report is also logged at info with its id, kind and
  reason only.
- MCP has no report tool.

### Blocks

A block is one person hiding another person's comments and stopping new contact with them
(see "Access rules"). Only the blocker sees it; the blocked person is never told.

- `GET /v1/blocks` → `{ blocked: [Person] }`, the people the caller blocked, sorted by name.
- `POST /v1/blocks` `{ person_id }` → 204, also when already blocked. The person must be one the
  caller knows (a friend or a current co-member, whatever blocks there are); anyone else answers
  404, checked first. A known placeholder (who cannot write anything), a deleted person and the
  caller answer 422 `cannot_block`.
- `DELETE /v1/blocks/{person_id}` → 204, also when not blocked.
- For the blocker, at read time: the comments list, `comment_count`, expense history and the
  activity feed (and its unread count) leave out comments and `comment_added` activities whose
  author or actor the caller blocked. Unblocking shows them again.
- `GET /v1/people` leaves out people in a block with the caller, either direction. Friends lists,
  group members and expenses still show them.
- Deleting an account deletes the blocks it made. Blocks against a deleted person stay: they still
  hide that person's old comments and list them under Blocked people, but no write is refused
  because of them. MCP has no block tool; the block rules apply to MCP writes as to REST.

### Expenses and payments

`ExpenseInput`:

```json
{
  "group_id": "uuid or null",
  "description": "Dinner at Lupa",
  "category": "dining",
  "currency": "USD",
  "total_minor": 8420,
  "date": "2026-11-20",
  "notes": "",
  "payers": [{ "person_id": "…", "paid_minor": 8420 }],
  "split": {
    "method": "equal | exact | percent | shares | adjustment | itemized",
    "participants": [{ "person_id": "…", "value": "33.3333" }],
    "items": [{ "id": "uuid, optional", "name": "Pasta", "amount_minor": 2400, "person_ids": ["…"] }],
    "extras_minor": 620
  },
  "repeat": "none | weekly | biweekly | monthly | yearly"
}
```

`value` is a string: minor units for `exact`/`adjustment`, decimal for `percent`/`shares`,
omitted for `equal`/`itemized`. An item's `person_ids` may be empty on a group expense: the line
is unclaimed (see "Item claims"). An item's `id` matters only on `PUT`: an id that names a line
of this expense keeps that line's id, so links and claims to it stay valid; an id that is not a
line of this expense is 422 `"item <id> is not on this expense"`; a line without an id gets a new
one; one id on two lines is 422 `"item <id> appears twice"`. `POST` and `preview` ignore item ids. `category` omitted → `Guess(description)`. For a group expense
every payer and participant must be a current member. For a direct expense the creator must be a
payer or participant. All people on an expense or payment, including people who claim one of
its lines, become friends of each other.

`Expense`: `{ id, kind, group_id, group_name, description, category, currency, total_minor,
date, notes, split_method, extras_minor, payers: [{ person: Person, paid_minor }],
shares: [{ person: Person, owed_minor, value }], items: [{ id, name, amount_minor, person_ids }],
repeat, recurring_schedule_id, receipt_url, comment_count, my_effect_minor, conversion_id,
rates_date, converted, created_by: Person, updated_by: Person, created_at, updated_at, deleted_at }`.
`recurring_schedule_id` is the expense's own schedule while `repeat` is not `none`; otherwise the
schedule that generated it, if any. Stop a schedule only when `repeat` is not `none`.
`created_at` and `updated_at` are RFC3339 timestamps that keep the microseconds they were stored
with, so two stamps of the same instant serialize identically and a reader can compare them as
strings.
`my_effect_minor` = my paid − my owed (positive: I lent; negative: I borrowed; 0: not involved).

`converted` = `{ currency, total_minor, my_share_minor, my_effect_minor, rates_date }`: the total,
my owed share and my effect in my default currency, with the latest cached rates. `my_share_minor`
is the sum of my owed shares, `my_effect_minor` is the expense's `my_effect_minor` converted (it
keeps that sign), and a row can show the converted value of the figure it shows. The label is
approximate because the rate is not the expense date's. It is left out when the expense is
already in my default currency, when rates are unavailable, or when no source publishes its
currency's rate; a read never fails because of FX, and one currency without a rate leaves the
other rows' converted figures alone.

`kind` is `expense`, `payment` or `conversion`. A conversion's ledger rows all carry the
`conversion_id` of the conversion and its `rates_date`; lists show one item per conversion, the
row named by the conversion's primary ledger row, with `kind: "conversion"`, `conversion_id`,
`currency` (the target) and the description `Converted to <currency>`. The `kind` filter of
`GET /v1/expenses` matches ledger rows, so `expense` and `payment` never return a conversion and
`conversion` returns the one collapsed item.

- `GET /v1/expenses?group_id&person_id&q&category&kind&date_from&date_to&include_deleted&cursor&limit`
  → `{ expenses: [Expense], next_cursor }`. `person_id` = entries involving both me and them; a
  conversion matches when the person is in any of its legs, not only the target leg the list
  collapses to. `q` matches description and notes (ILIKE).
- `POST /v1/expenses` `ExpenseInput` → `Expense` (201).
- `GET /v1/expenses/{id}`, `PUT /v1/expenses/{id}` `ExpenseInput` (an update may carry
  `expected_updated_at`, an RFC3339 timestamp: when set and different from the expense's current
  `updated_at`, the update answers 409 "this expense changed after you saved it" and writes
  nothing; only the editor's Undo sends it. `updated_at` and `updated_by` version the whole
  editable ledger state — description, category, amount, split and payers, group, items and their
  claims, and the repeat choice — so every write to it moves the pair, including a direct stop of
  the expense's schedule; the receipt attachment is not part of that version. A write always sets
  `updated_at` strictly later than the value it replaces — at least one microsecond, even when the
  writer proposes an earlier or equal timestamp — so one stored timestamp names one committed
  state and `expected_updated_at` never matches a later write. Changing `repeat` updates or
  stops the schedule; turning repeat on, or changing the date or frequency of a repeating
  expense, continues at the first occurrence after the latest copy that is on or after today;
  missed periods are not backfilled. Creating an expense with a past date and repeat on does
  backfill), `DELETE /v1/expenses/{id}` (soft), `POST /v1/expenses/{id}/restore` (a group
  expense, payment included, whose payer or participant is no longer a current member cannot
  be restored: 422 naming that person).
  Restoring a recurring expense resumes its schedule from the first occurrence on or after
  the restore day, without the missed ones.
- `POST /v1/expenses/preview?expense_id=<uuid>` `ExpenseInput` → `{ shares: [{ person_id, owed_minor }] }` or the
  validation error. A preview runs the same checks as saving (including that every person exists,
  is not a deleted person being newly added, and is a current member for a group expense), and
  writes nothing. Without `expense_id` it previews a create; with `expense_id` the preview runs
  the update rules for that expense, so an expense being edited may keep a deleted person who is
  already on it and a payment or conversion leg is refused, exactly as `PUT` refuses them. The
  web and mobile editors (with `expense_id` when editing) and the MCP dry-run use it.
- `GET /v1/expenses/{id}/history` → `{ activities: [Activity] }`.
- `GET|POST /v1/expenses/{id}/comments` `{ body }`, `DELETE /v1/expenses/{id}/comments/{comment_id}`
  (author only). Deleting a comment removes its text from the activity feed, expense history,
  agent views and pending notifications.
- `PUT /v1/expenses/{id}/receipt` multipart field `file` (image/jpeg, png, webp, heic, pdf;
  max 10 MB) → the complete `Expense`, `repeat` and `let_people_claim_items` included;
  `GET /v1/expenses/{id}/receipt` streams it; `DELETE` removes it and answers 204 with no body.
  A receipt write changes the receipt columns only: it leaves `updated_at` and `updated_by`
  alone, so a receipt replaced during an edit does not stop that edit's Undo, and Undo never
  restores or removes a receipt. `receipt_url` carries its own
  version, an opaque SHA256 digest of the stored file reference (a fresh reference per write), so
  a replaced receipt gets a new URL while an unchanged one keeps it; clients use it as given and
  the stored path is never exposed. Stored under `UPLOAD_DIR`.
- `POST /v1/payments` `{ group_id?, from_person_id, to_person_id, currency, amount_minor, date,
  notes? }` → `Expense` (kind `payment`). `PUT /v1/payments/{id}` same body.
- Item claims (below).
- `GET /v1/recurring` → `{ schedules: [{ id, frequency, next_date, template: Expense }] }`.
  `DELETE /v1/recurring/{id}` stops it and moves the template expense's `updated_at` and
  `updated_by` in the same transaction, under the expense row's lock, so an editor's Undo that
  still carries the older version conflicts instead of restarting a schedule somebody stopped.
  That stop is metadata on the template only: it moves `updated_at` and `updated_by`, adds no
  expense history activity of its own and sends no notification. The runner's own stops and its
  advancement of `next_date` leave the version alone: they do not change the person's repeat
  choice. A background loop in the API (every 15 minutes, and at
  start) creates due expenses by copying the template with the due date and advances `next_date`
  until it is in the future.
- `GET /v1/categories` → `{ categories: [{ id, label, section, section_label, icon }] }`.

Validation errors return 422 with Huma's error model; the `detail` names the rule, such as
`"split percents add up to 99.5, not 100"` or `"payers paid 80.00, total is 84.20"`.

### Item claims

A line of an itemized group expense can be saved with no people (`person_ids: []`). It is then
**unclaimed** and the payers carry it, in proportion to what each paid, until someone claims it.

- A non-repeating itemized group expense can set `let_people_claim_items: true` on create or edit
  to collect personal confirmations. When omitted, a new expense with unclaimed lines collects
  confirmations and edits preserve the existing setting. These expenses post immediately and
  keep their live balance calculations. Existing open receipts with unclaimed lines also collect
  confirmations after upgrade.
- `POST /v1/expenses/{id}/item-claims/confirm` returns 204 and records confirmation for the
  authenticated group member. It works with no claims of their own or with unclaimed lines.
  A later change to that person's claims reopens their confirmation. Editing the monetary split,
  payers, currency or group reopens confirmations for everyone.
- Expense responses include `needs_item_claim_confirmation: true` for a viewer who still needs
  to confirm. `GET /v1/expenses?group_id=…&prioritize_item_claims=true` returns those expenses
  ahead of the other matching expenses. Both sets keep their usual date ordering and pagination.
Balances stay complete at every moment and need no finalize step: whether an expense has open
lines is read from its items. Rules:

- Unclaimed lines are refused on a direct expense: 422 `"item \"<name>\" has no people"` (the
  existing rule). Visibility of a direct expense comes from its payers and participants, so a friend
  with nothing claimed could not see the bill.
- Unclaimed lines are refused on an expense that repeats: 422
  `"a repeating expense cannot have unclaimed lines"`.
- Anyone who can see the expense may claim or unclaim a line, for themselves or for another
  current member of the group (placeholders included). The person must be a current group member,
  else 422 `"<name> is not a current member of this group"`, and must not be a deleted person (422
  `"a deleted person cannot take part in an expense"`).
- `POST /v1/expenses/{id}/items/{item_id}/claims` `{ person_id?, everyone? }` → `Expense`.
  Send `everyone: true` without `person_id` to add all current, non-deleted group members to
  the line in one transaction. Each person can still opt out. Omit both fields to claim for yourself.
  Adds the person to the line. Claiming a line the person already has changes nothing and records
  nothing.
- `DELETE /v1/expenses/{id}/items/{item_id}/claims/{person_id}` → `Expense`. Removes the person
  from the line; when nobody is left the line is unclaimed again. Removing a person who is not on
  the line changes nothing and records nothing.
- Only lines of an itemized group expense can be claimed: a direct or non-itemized expense →
  422 `"only lines of an itemized group expense can be claimed"`.
- A missing expense, an expense I cannot see, a payment, a conversion or an item that is not on
  that expense → 404. A deleted expense answers as `PUT` does for a deleted expense.
- Each claim change runs in one transaction that locks the expense row
  (`SELECT … FOR UPDATE`), changes the one line's assignees, recomputes every share with the split
  math and writes the shares, so two people claiming at once never lose each other's claim and the
  shares always match the lines. It updates `updated_by`/`updated_at`, but records `item_claimed`
  or `item_unclaimed`, not `expense_updated`.
- The editor's `PUT` replaces every line's people with what it sends, so a client sends back the
  `person_ids` it read and the line `id`s.


- `GET /v1/balances` → `{ totals: [{ currency, owed_to_me_minor, i_owe_minor, net_minor }],
  converted: { currency, owed_to_me_minor, i_owe_minor, net_minor, rates_date } | null,
  friends: [{ person, balances: [Money], converted, groups?: [{ group_id, group_name, balances: [Money] }],
  direct?: [Money] }],
  groups: [{ group_id, balances: [Money], converted }] }`.
  `friends` includes everyone with a non-zero balance plus every friend (zero balances empty).
  `converted` uses my default currency and the FX gateway; null if rates are unavailable.
  A friend row's optional `groups` and `direct` are the same per-group and direct breakdown the
  Balance Explanation returns, signed like the row's `balances` and summing to it per currency;
  archived groups are included. The fields are absent when the breakdown is empty.
- A row's `converted` is `{ currency, amount_minor, rates_date }`: the row's balance in my
  default currency, signed like the row's balances. It is present only when the row has a non-zero
  balance in at least one currency other than my default and the rates are available. One rates
  fetch per currency per request serves every row, and a currency no source publishes costs its
  own rows their figure without emptying the others'.
- `GET /v1/groups/{id}/balances?simplify=true|false` → `{ members: [{ person, balances: [Money],
  converted }], debts: [{ from: Person, to: Person, currency, amount_minor }], simplified }`.
  The optional `simplify` query returns the debts as if the group's simplify-debts setting had
  that value, without saving it; `simplified` reports the value in effect for the response.
  Without the query the group's saved setting applies.
- `GET /v1/friends/{person_id}/balance` → `{ person, balances: [Money], converted, groups:
  [{ group_id, group_name, balances: [Money], converted }], direct: [Money] }` (the Balance
  Explanation).
- `GET /v1/settle-up?group_id&person_id` → `{ suggestions: [{ from: Person, to: Person, currency,
  amount_minor, group_id }] }`, only debts where I am `from` or `to`. Without `group_id` it
  covers direct debts and every group, one row per (counterparty, group, currency).
- `POST /v1/reminders` `{ person_id, group_id? }` → 204, records `reminder_sent`.
  The recipient must owe the sender in at least one currency. A group reminder uses the
  group's displayed debts, and a friend reminder uses the friend balance. No matching
  debt returns 422 (`this person does not owe you`) without recording an activity.
- `GET /v1/insights?group_id&date_from&date_to` → my share in my default currency (other
  currencies converted, `approximate: true` when any were): `{ currency, approximate,
  rates_date (string date or null: the latest quote date used converting my share, null
  when my share needed no conversion), left_out_currencies: [string], my_share_minor,
  paid_minor,
  by_category: [{ category, amount_minor }], by_month: [{ month: "2026-11", my_share_minor,
  paid_minor }], top_expenses: [Expense] }`. Amounts in a currency that has no rate, or all foreign amounts
  while rates are unavailable, are left out of every figure instead of failing the read, and their
  codes are listed in `left_out_currencies` (empty when nothing was left out).
- `GET /v1/groups/{id}/totals?date_from&date_to` → `{ totals: [{ currency, spent_minor,
  members: [{ person, paid_minor, share_minor }] }] }` (payments excluded).
- `GET /v1/fx/rates?base=USD` → `{ base, date, rates: { "EUR": "0.9213" } }`. Gateway uses
  `https://api.frankfurter.dev/v1/latest?base=…`, cached in Redis for 12 hours. Frankfurter
  publishes only the ECB currencies (it answers 404 for a base it does not know, such as TWD), so
  `FX_FALLBACK_BASE_URL` names the sources that fill the rest, tried in order:
  `https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/…` and its
  documented mirror `https://latest.currency-api.pages.dev/v1/currencies/…`. Their quotes are kept
  exact, filtered to the codes ChipIn accepts, and cached under their own key for 12 hours. The
  primary source wins where both publish a rate; the fallback answers only for the currencies
  Frankfurter does not have. A Frankfurter outage is never served from the fallback: for the
  currencies it publishes, an outage stays a temporary failure.

### Currency conversion endpoints

- `GET /v1/conversions/preview?group_id|person_id&currency=CAD` → `{ currency, rates_date,
  rates: [{ currency, rate, date }], legs: [{ person, from: [Money], to: Money }] }`: what each
  person's balance becomes, without writing. `rates` is the plan's rate table: one exact
  decimal quote per converted currency into the target, each with the date of the table it came
  from; `rates_date` is the latest of those dates. `from` lists every balance
  before the conversion — their net in each converted currency, then their existing balance in
  the target currency last when it is not zero — and `to` is their resulting balance in the
  target. 422
  when the scope has no balance in a currency other than the target, 404 for a group I
  am not in or a person I am not friends with. A rate no source publishes is a 422 whose detail
  names the currency, because retrying never helps:
  `"ChipIn has no exchange rate for TWD, so it cannot convert these balances."` A gateway that
  cannot be reached, or rates that arrive invalid, is a temporary failure and answers 503
  (`rates_unavailable`) with `"Exchange rates are unavailable right now. Try again later."`
  That second message also covers a quote only the fallback publishes while the fallback itself
  is down: the rate may exist, so the currency is not reported as unpublishable, and a
  conversion that needs only Frankfurter's quotes still succeeds. A balance read never fails
  because of either: the rows held in a currency without a rate lose their `converted` figure and
  every other row keeps theirs.
- `POST /v1/conversions` `{ group_id? , person_id?, currency, date? }` (exactly one of group_id and
  person_id) → `{ id, scope, group_id, currency, rates_date, rates: [{ currency, rate, date }],
  created_by: Person, created_at, deleted_at, legs }` (201), where `rates` is the stored
  conversion's rate table, as on the preview. Conversions recorded before 2026-12-13 have no
  target-currency part in `from`, and their rates carry no date. Access follows recording a
  payment: a current
  group member, or one of the two people of a direct friendship. `date` (`YYYY-MM-DD`) is the
  date the conversion's ledger rows carry, so lists show it on the day the person converted:
  both clients send the device's local date. It must be within one day of the server's UTC
  date, the span every time zone covers; a malformed date or any other date is a 422
  `invalid_request`. Without `date` the rows carry the
  UTC date, which is what an agent's `convert_balances` gets. Clients show `created_at` in the
  viewer's time zone.
- `GET /v1/conversions/{id}` → the same body. `DELETE /v1/conversions/{id}` soft deletes every
  ledger leg (undo; 204) and records `conversion_deleted`. `POST /v1/conversions/{id}/restore`
  brings them back, records `conversion_restored` and returns the conversion; restoring one that
  is not deleted changes nothing and records nothing.
- Lists that return expenses and payments (a group's or friend's expense list, `GET /v1/expenses`)
  show a conversion as one item, as described under Expenses. The export
  `GET /v1/export/expenses.csv` writes every conversion leg as pairwise `Payment` rows, one sender
  and one receiver each, splitting the leg so every person's net for it still holds and the CSV
  round-trips balances; conversions never appear as costs.

### Activity

`Activity`: `{ id, kind, actor: Person | null, via_agent, group_id, group_name, expense_id,
payload: { expense_description, total_minor, currency, changed_fields, comment_body,
subject_person: Person | null }, my_effect_minor,
subject_expense: { currency, total_minor, kind }, created_at, read }`.
`subject_expense` (kind "expense" or "payment") carries the subject expense's live values,
read with `my_effect_minor` from its current payer and share rows, and only while the caller
can still access that expense (the same membership/involvement rule as
`GET /v1/expenses/{id}`, without its deleted filter); `subject_expense` is omitted when the
activity has no expense or payment subject, or when the caller cannot access the expense now
(for example after removal from the group), and then `my_effect_minor` is 0. A client amounts an expense or payment row from
the live values when `subject_expense` is present, and from its payload `total_minor`/
`currency` as a neutral recorded total otherwise; a deleted expense or an item claim always
uses the payload pair.

- `GET /v1/activity?group_id&from_others&cursor&limit` → `{ activities: [Activity], next_cursor }`.
  `from_others=true` leaves out activities whose actor is the caller. It does not change
  `GET /v1/activity/unread-count`, which stays the count of all unread activities.
- `GET /v1/activity/unread-count` → `{ count }`.
- `POST /v1/activity/read` `{ activity_ids?: [] }` (omitted = all) → 204. At most 200
  `activity_ids` per request.

### Push notifications

A push notification is a short message about one or more activities, sent to a person's phones.
Only the mobile app registers for pushes; web has none (see "Platform differences" in
`mobile/README.md`). Every endpoint below needs a session: an OAuth access token gets 403
`session_required`.

- `PUT /v1/me/push-devices` `{ token, platform }` → 204. `token` is an Expo push token
  (`ExponentPushToken[…]` or `ExpoPushToken[…]`, at most 200 characters); `platform` is `ios` or
  `android`. Anything else gets 422. The call is an upsert keyed by token: a token registered by
  another person moves to the caller, because one phone belongs to whoever is signed in on it.
- `DELETE /v1/me/push-devices?token=` → 204, also when the caller has no such token. The app calls
  it before it signs out or deletes the account.
- `GET /v1/me/notification-preferences` → `{ expenses, payments, comments }`, three booleans,
  each true until the person turns it off.
- `PATCH /v1/me/notification-preferences` `{ expenses?, payments?, comments? }` → the full
  preferences.

Deleting an account deletes its devices.

**Which activities push.** When an activity is recorded, each recipient except the actor gets a
pending push (`activity_recipients.push_state = 'pending'`); rows recorded before this feature
have `'none'` and never push. A dispatcher decides each pending row when it sends, with the
recipient's preferences and the expense as it is at that moment. "Involved" means the recipient
is a payer or has a share row on the expense; "my effect" is paid − owed on that expense, in the
expense's currency.

| Kind | Pushes to | Preference |
| --- | --- | --- |
| `expense_created` | involved recipients | `expenses` |
| `expense_updated` | involved recipients, only when `changed_fields` has `amount`, `currency`, `payers` or `split` | `expenses` |
| `expense_deleted` | recipients who were involved | `expenses` |
| `member_added` | the added person only (`subject_person_id`) | `expenses` |
| `payment_recorded` | the payment's payer and receiver | `payments` |
| `reminder_sent` | the reminded person | `payments` |
| `comment_added` | involved recipients | `comments` |

A `comment_added` row whose recipient blocked the actor is skipped as well. Every other kind, and
every row that fails its condition, whose preference is off, or that the
recipient already read in the feed before it was sent, becomes `'skipped'`. A person removed from an expense by an edit is not involved afterwards, so the edit
stays in their feed only.

**Batching.** The dispatcher runs every 5 seconds. It sends a person's pending rows when the
newest is at least 20 seconds old or the oldest at least 2 minutes old, so a burst of entries
becomes one push. Each person is decided in a transaction of their own, under a per-person
advisory lock, so two API processes never split or repeat one person's batch; that transaction
marks each row `'sent'` or `'skipped'`. A row that cannot be read is skipped, and one person's
failure does not stop the others. A push that the provider refuses is not retried, and a failed
request does not stop the requests after it.

**Text.** Amounts are `money.FormatDecimal` and the ISO code, such as `24.50 USD`. `<actor>` is
the actor's current name, followed by ` (via agent)` when the activity has `via_agent`. Effects:
"you owe X" when my effect is negative, "you get back X" when positive, capitalised when it
starts a sentence. With a zero effect the effect sentence is dropped: `Alex added Dinner.`,
`Alex changed Dinner.` A cut comment keeps its first 119 characters (runes) and adds "…", so
it is 120 in all.

| Kind | Title | Body |
| --- | --- | --- |
| `expense_created` | group name, or "ChipIn" without a group | `<actor> added <description>. <Effect>.` |
| `expense_updated` | same | `<actor> changed <description>. Now <effect>.` (`Now` omitted with no effect) |
| `expense_deleted` | same | `<actor> deleted <description> (<total>).` |
| `member_added` | group name | `<actor> added you to <group>.` |
| `payment_recorded` to the receiver | same | `<payer> paid you <total>.` |
| `payment_recorded` to the payer | same | `<actor> recorded your <total> payment to <receiver>.` |
| `reminder_sent` | "ChipIn" | `<actor> reminded you to settle up.` |
| `comment_added` | description | `<actor>: <comment, cut to 120 characters with "…">` |

When the actor is the payer, the payer gets no push, because the actor never does. When two or
more rows push together, one push goes out instead: title "ChipIn", body "`<n>` updates from
`<first actor>`" when one actor made them all, else "`<n>` updates from `<first actor>` and
`<k>` others" ("and 1 other" when `k` is 1). Every push carries `badge`, the recipient's unread count after the batch, and
`data.path`, the app route to open: `/expense/<expense_id>` for expense, payment and comment kinds,
`/group/<group_id>` for `member_added`, `/friend/<actor_id>` for `reminder_sent`, `/activity` for
a combined push.

**Delivery.** The server posts to Expo's push service (`EXPO_PUSH_URL`, default
`https://exp.host/--/api/v2/push/send`), at most 100 messages a request, each with
`sound: "default"` so iOS does not deliver it silently and `channelId: "default"`, the Android
channel the app creates, with
`Authorization: Bearer <EXPO_ACCESS_TOKEN>` when that is set. A ticket with the error
`DeviceNotRegistered` deletes that token. `PUSH_NOTIFICATIONS=off` stops the dispatcher; pending
rows then stay pending and are skipped as stale (older than 1 hour) when it starts again. A
self-hosted server sends to the same Expo project as the official one, since Expo holds the
app's APNs key.

### Import and export

- `GET /v1/export/expenses.csv?group_id` → CSV with header
  `Date,Description,Category,Cost,Currency,<Person name>...` where each person column is that
  person's net effect (paid − owed) as a decimal. Same layout as the Splitwise export so it
  imports elsewhere. A person column whose name is already taken gets ' (2)', ' (3)' and so
  on; a real name always keeps its own column, so the numbers can skip.
- `POST /v1/groups/{id}/import/preview` multipart `file` (a Splitwise CSV export) →
  `{ people_columns: [string], row_count, payment_count, currencies: [string],
  suggested_mapping: [{ column, person_id | null }],
  sample_rows: [{ date, description, category, cost, currency, is_payment, paid_by_columns }] }`.
  `sample_rows` holds the first three rows; `paid_by_columns` names the CSV person columns with a
  positive net in each row, or every column when every net is zero, so clients resolve the payer
  through the current mapping. Rows with an
  empty date (the trailing "Total balance" line) are skipped.
- `POST /v1/groups/{id}/import` multipart `file` + `mapping` JSON
  `[{ column, person_id } | { column, create_placeholder_name }]` → `{ imported_count }`.
  Reconstruction per row with cost C and nets n_i: category `Payment` → a payment from the
  positive to the negative person. Otherwise payers are the people with n_i > 0, each paying
  `Allocate(C, n_i)`, and every person's `owed = paid − n_i` (exact split). When every n_i is
  0 (each person paid their own share), every person with a value in the row is both payer and
  participant, each paying and owing `Allocate(C, equal)`, so balances are unchanged. The API
  validates every row first. The new placeholders and group memberships, all rows, and the
  activities commit in one transaction, including one `expense_created` activity summarising the
  import. If validation fails, the API returns the headline in `detail` and the recovery in
  `recovery`: a row problem reads "Row <n>: ..." (n is the file's physical line, blank lines
  included) with recovery "Fix the file and choose it again. Nothing was imported.", and a mapping
  problem (including a mapped person who stops being a current member before the import commits)
  with recovery "Review the mapping and try again. Nothing was imported." No rows, placeholders or
  memberships were imported in either case.

## Agent authorization (OAuth 2.1)

Agents (MCP clients, scripts, CLIs) authenticate with OAuth 2.1 access tokens. The API is the
authorization server and the resource server; there are no API keys. People approve an agent in
a signed-in ChipIn client: the web app shows the consent page, and both the web app and the mobile
app approve device codes. Browser and mobile sessions (`chs_…`) are unchanged and are not OAuth
tokens.

### Tokens and identifiers

| Thing | Format | Lifetime |
| --- | --- | --- |
| Registered client id | `cic_` + 32 random base62 chars | until the server deletes it |
| Metadata document client id | the `https://` URL of the document | cached, see below |
| Authorization code | 43 random base64url chars | 10 minutes, single use |
| Device code / user code | 43 random base64url chars / `XXXX-XXXX` from `BCDFGHJKLMNPQRSTVWXZ` | 10 minutes |
| Access token | `cia_` + 43 random base64url chars | 1 hour (`OAUTH_ACCESS_TOKEN_TTL`) |
| Refresh token | `cir_` + 43 random base64url chars | 90 days from its issue, sliding with each rotation (`OAUTH_REFRESH_TOKEN_TTL`) |

The server stores only SHA-256 hashes of codes and tokens. A **grant** is one approval: one person,
one client, a scope set, and the family of tokens issued from it. Each approval creates a new grant,
so two machines running the same client are two grants. Revoking a grant ends every token in it at
once.

Scopes are `api.read` and `api.write`; a request without `scope` gets both. `GET`/`HEAD` REST calls
and MCP read tools need `api.read`; every other REST call and the MCP write tools need `api.write`.
A token without the scope gets 403 `insufficient_scope` with
`WWW-Authenticate: Bearer error="insufficient_scope", scope="<needed>"` (an MCP tool returns a tool
error that names the scope instead).

The audience is the server's public origin. `resource` (RFC 8707) is optional on authorize, token
and device requests; when present it must be `<origin>`, `<origin>/` or `<origin>/mcp`, otherwise
`invalid_target`. One token works for both REST and MCP.

### Discovery

- `GET /.well-known/oauth-protected-resource` → `{ resource: "<origin>", authorization_servers:
  ["<origin>"], scopes_supported, bearer_methods_supported: ["header"], resource_name: "ChipIn" }`.
- `GET /.well-known/oauth-protected-resource/mcp` → the same with `resource: "<origin>/mcp"`.
- `GET /.well-known/oauth-authorization-server` (RFC 8414) → `issuer`, `authorization_endpoint`
  (`/oauth2/authorize`), `token_endpoint` (`/oauth2/token`), `registration_endpoint`
  (`/oauth2/register`), `device_authorization_endpoint` (`/oauth2/device_authorization`),
  `revocation_endpoint` (`/oauth2/revoke`), `response_types_supported: ["code"]`,
  `grant_types_supported: ["authorization_code", "refresh_token",
  "urn:ietf:params:oauth:grant-type:device_code"]`, `code_challenge_methods_supported: ["S256"]`,
  `token_endpoint_auth_methods_supported: ["none"]`, `scopes_supported`,
  `client_id_metadata_document_supported: true`.
- Every 401 from the REST API carries `WWW-Authenticate: Bearer
  resource_metadata="<origin>/.well-known/oauth-protected-resource"`; a 401 from `/mcp` points at
  `.../oauth-protected-resource/mcp`.
- `GET /auth.md` is the prose guide agents read: it follows the auth.md document format, points at
  the metadata above, and describes registration, the browser flow and the device flow.

All of these, `/oauth2/*` and `/mcp` are served on the public origin, the same one the web app uses.

### Clients

Every client is public (no secret, `token_endpoint_auth_method: "none"`) and must use PKCE S256 for
the code flow. A client identifies itself in one of two ways:

- **Dynamic registration** (RFC 7591): `POST /oauth2/register` with JSON `{ client_name,
  redirect_uris?, grant_types?, token_endpoint_auth_method?, client_uri?, logo_uri?, software_id?,
  software_version? }` → 201 with `client_id`, `client_id_issued_at` and the stored metadata.
  `grant_types` defaults to `["authorization_code", "refresh_token"]` and may also hold the device
  grant; `authorization_code` needs at least one redirect URI. `client_name` is required, at most
  100 characters; at most 10 redirect URIs of at most 2048 characters. A secret-based auth method
  gets 400 `invalid_client_metadata`; a bad redirect URI gets 400 `invalid_redirect_uri`.
- **Client ID Metadata Document**: the `client_id` is an `https://` URL with a path. The server
  fetches it (5-second timeout, at most 5 KB, no redirects to another host), and the JSON must have
  `client_id` equal to that URL, `client_name`, `redirect_uris`, and no secret-based auth method.
  The document is cached for its `Cache-Control` max-age, between 5 minutes and 24 hours. The fetch
  refuses hosts that resolve to loopback, private, link-local or unspecified addresses; outside
  `APP_ENV=production` it also accepts `http://` on loopback so tests can serve a document.

Redirect URIs: `https://` URIs match exactly. `http://localhost`, `http://127.0.0.1` and
`http://[::1]` match with any port (RFC 8252). A private-use scheme (for example `cursor://…`)
matches exactly; `javascript`, `data`, `file`, `vbscript`, `blob` and `about` are refused. Any other
`http://` URI is refused.

The consent page names the client by `client_name` and the host of its metadata URL, or for a
registered client the host of its first redirect URI, with "Not verified by ChipIn" under it.

### Authorization code flow

1. `GET /oauth2/authorize?response_type=code&client_id&redirect_uri&code_challenge
   &code_challenge_method=S256&state?&scope?&resource?`. An unknown client or a redirect URI that
   does not match is never redirected to: the browser goes to `<web>/authorize?error=<code>`, which
   explains it. Every other problem (missing PKCE, bad scope, bad resource, unsupported
   response type) redirects to the redirect URI with `error` and `state`. A valid request is stored
   for 10 minutes and the browser goes to `<web>/authorize?request=<id>`.
2. The web consent page needs a signed-in browser session; a signed-out visitor signs in and comes
   back. It loads `GET /v1/oauth/authorization-requests/{id}` → `{ client: OAuthClient, scopes,
   expires_at }` (404 `authorization_request_not_found` once used or expired) and posts
   `POST /v1/oauth/authorization-requests/{id}/decision { approve: boolean }` → `{ redirect_to }`:
   with `code` and `state` on approve, with `error=access_denied` and `state` on deny. The page then
   navigates to `redirect_to`.
3. `POST /oauth2/token` (form) `grant_type=authorization_code&code&redirect_uri&client_id
   &code_verifier` → `{ access_token, token_type: "Bearer", expires_in, refresh_token, scope }`.
   A code used twice fails with `invalid_grant` and revokes the grant it produced.

### Device flow (RFC 8628)

1. `POST /oauth2/device_authorization` (form) `client_id&scope?&resource?` → `{ device_code,
   user_code, verification_uri: "<web>/device", verification_uri_complete:
   "<web>/device?user_code=…", expires_in: 600, interval: 5 }`. The client must be allowed the
   device grant (a metadata document client always is).
2. The person enters the code in the web app (`/device`) or the mobile app (Settings → Agents →
   **Approve a device**). Both use `GET /v1/oauth/device-requests/{user_code}` → `{ user_code,
   client: OAuthClient, scopes, expires_at }` and `POST /v1/oauth/device-requests/{user_code}/decision
   { approve: boolean }` → 204. The code is matched case-insensitively with spaces and dashes
   ignored; an unknown, used or expired code gets 404 `device_request_not_found`.
3. The client polls `POST /oauth2/token` `grant_type=urn:ietf:params:oauth:grant-type:device_code
   &device_code&client_id` and gets `authorization_pending`, `slow_down` (polling faster than the
   interval; the interval grows by 5 seconds), `access_denied`, `expired_token`, or the tokens.

### Refresh and revocation

- `grant_type=refresh_token&refresh_token&client_id&scope?` rotates: the old refresh token stops
  working and a new pair is returned. `scope` may narrow, never widen. Presenting a refresh token
  that was already rotated revokes the whole grant (`invalid_grant`).
- `POST /oauth2/revoke` (RFC 7009, form `token&token_type_hint?&client_id`) revokes the grant the
  token belongs to and always answers 200.

### Connections

`OAuthClient`: `{ id, name, uri (nullable), logo_uri (nullable), kind: "registered" |
"metadata_document", verified_host (nullable) }`.

- `GET /v1/oauth/connections` → `[{ id, client: OAuthClient, scopes, created_at, last_used_at }]`,
  one per active grant, newest first. `last_used_at` is updated at most once a minute.
- `DELETE /v1/oauth/connections/{id}` → 204: revokes the grant; its tokens get 401 at once.

Every `/v1/oauth/*` route needs a browser or mobile session: an OAuth access token gets 403
`session_required`, so an agent can never approve another agent or list connections. Errors on
`/oauth2/*` use the RFC 6749 JSON shape `{ error, error_description }`; `/v1/oauth/*` uses the
API's normal error shape.

A request authenticated with an OAuth access token is an agent request: its activities have
`via_agent: true`. Deleting an account deletes its grants and tokens; the App Review reset deletes
the review person's grants.

## MCP (`/mcp`)

Served by the API with the official Go SDK (`github.com/modelcontextprotocol/go-sdk`),
Streamable HTTP, authenticated with an OAuth access token (`Authorization: Bearer cia_…`, see
"Agent authorization (OAuth 2.1)"). A request without a valid token gets 401 with
`WWW-Authenticate: Bearer resource_metadata="<origin>/.well-known/oauth-protected-resource/mcp"`,
so a standard MCP client discovers the server, registers and signs the person in by itself.

Tools call the same services as REST. Amounts are decimal strings. People, groups and categories
accept an id or a name; a name resolves only on a unique case-insensitive match, an ambiguous name
fails listing the candidates, and a missing name fails listing the closest matches. `me` means the
caller. A person name resolves against the same set as `GET /v1/people` (no 20-row cap), and
an id also resolves to a deleted friend, so a payment still reaches them and a co-member
stays resolvable after the friendship is removed. `create_group` with `default_currency`
omitted uses the caller's own default currency (REST `POST /v1/groups` still requires the
field). `get_group_balances`' sentence writes each debt as "<from> owes <to>
<amount> <currency>". An unexpected service or database failure answers the tool with the
generic text `internal error` and is logged server-side with the underlying cause; a bad
argument or a domain rule keeps its own message, except exchange rates being unavailable,
which answers "Exchange rates are unavailable right now. Try again later." (the cause is
logged, never shown).

`whoami`, `list_groups`, `get_group`, `create_group`, `add_group_member`, `list_friends`,
`add_friend`, `get_balances`, `explain_balance` (friend), `get_group_balances`,
`list_expenses` (filters as REST), `get_expense`, `add_expense`, `update_expense`,
`delete_expense`, `restore_expense`, `claim_items`, `unclaim_items`, `record_payment`, `settle_up_suggestions`,
`convert_balances` (group or person, target currency), `add_comment`, `list_activity`,
`list_categories`.

`add_expense` defaults: payer `me` paying the full amount. For a group expense naming neither
participants nor method, the group's default split over its live members (method and weights:
`equal`, or `shares` with each live member's default weight when any live member has one, a live
member with no weight taking the smallest live weight). For a group expense naming `shares` but
no participants, the live members with the group weights (weight 1 each when the group has none).
For a group expense naming another method but no participants, the live members with that method;
`exact`, `percent` and `adjustment` need a value for every participant. An explicit participants
list without a method splits equally. For a direct expense, me + the named friends with method
`equal`. Currency = group default (else my default), date today, category guessed. A line that
names nobody is shared by every participant, unless `leave_unclaimed: true`, which leaves such
lines unclaimed so the group's members claim them (group expenses only; a receipt-reading agent
uses it when it does not know who ordered what).
`get_expense` lists each line with its people or "unclaimed". `claim_items` and `unclaim_items`
take an expense id, `items` (line ids or exact line names; a name must match one line of that
expense) and `person` (default `me`), and apply the claim rules above. Every reference is resolved
first, so one bad reference changes nothing; then each line is its own claim change with its own
activity. `update_expense` takes `leave_unclaimed` too, for the replacement lines it sends. Changing its currency keeps every written amount (total, extras, payers, items and exact/adjustment participant values) in the new currency, and refuses an amount that does not fit the new currency's decimals unless that amount is passed explicitly. With one payer, that payer follows a new amount or currency. `dry_run: true` returns the computed shares without saving. Every tool result is a short human-readable sentence plus structured JSON content.

Read tools (need `api.read`): `whoami`, `list_*`, `get_*`, `explain_balance`,
`settle_up_suggestions`. Every other tool writes and needs `api.write`, including `add_expense` with
`dry_run` and `convert_balances`.

Write tools mark their activities `via_agent`.
