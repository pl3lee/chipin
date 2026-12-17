# Web end-to-end suite

Playwright drives the production build of the web app against the stack from [`e2e/up.sh`](../../e2e/README.md).
Every test runs through the real web BFF and the real Go API with the seeded data. `e2e/global-setup.ts`
waits for the stack and reseeds it, and each spec file reseeds again in `beforeAll`, so the files do
not depend on each other's writes.

```bash
e2e/up.sh
pnpm --filter web exec playwright test                 # all three projects
pnpm --filter web exec playwright test --project=chromium
pnpm --filter web exec playwright test e2e/friends.spec.ts --project=webkit
```

Projects:

| Project | Device | Runs |
| --- | --- | --- |
| `chromium` | Desktop Chrome, 1440×1000 | every test without `@mobile` |
| `webkit` | Desktop Safari, 1440×1000 | every test without `@mobile` |
| `mobile-chromium` | Pixel 5 | only tests tagged `@mobile` |

Failures keep a trace and a screenshot in `web/e2e/.output`, and CI uploads them with the harness logs.

CI runs the suite as four jobs with one stack each. `e2e/shard.sh <index> <total>` prints the spec
files of one shard: it takes every `e2e/*.spec.ts`, weighs each by the measured seconds of its
tests on both desktop projects and packs them longest first into the emptiest shard, so a spec
added later runs in a shard without anyone editing the workflow. A file the table does not know
weighs 20s. `playwright test --shard i/4` is not used because it hands a shard whole files:
`expenses.spec.ts` alone is 219s, against 135s for each of the other three shards.

## How tests talk to the app

- `support/app.ts`: open the app, wait for notifications, resolve seeded groups/expenses, dialog helpers.
- `support/expense.ts`: fill the expense editor, including every split method, and save it.
- `support/harness.ts`: direct API reads and writes (including `createItemizedExpense` for a group
  bill whose lines start unclaimed), `POST /test/auth/session` for a second user, the signed
  `chipin_session` cookie that logs a browser context in as that user, and `e2e/reset.sh`.
- `support/env.ts`: the `E2E_*` ports and secrets from `e2e/lib.sh`, with the harness defaults.

The API runs with `APP_ENV=test` and `E2E_AUTH_SECRET`, so `POST /test/auth/session` creates a real
account for a test email. The suite uses that for multi-user flows (a second member's activity, joining
an invite, leaving a group). One spec asserts the invite-only server rules against the second API on
`E2E_INVITED_API_PORT`. The bypass signs every browser in, so the email sign-up test and the App
Review sign-in spec use the signed-out web app on `E2E_SIGNED_OUT_WEB_URL`, whose API runs without
it. The other email test, which connects email from Settings, stays on the main app.

Locators use roles and accessible names. Where the app had a control without one, the suite test
failed first; two small `fix(web)` commits added the missing names or behaviour.

## Flow coverage

Every row is a user-facing web flow with the spec and test that covers it.

### Shell, navigation and account

| Flow | Spec · test |
| --- | --- |
| Sign in through the local bypass and load the seeded shell | `shell.spec.ts` · signs in through the local bypass and shows the seeded shell |
| Keep the session across a reload | `shell.spec.ts` · keeps the session across a reload |
| Navigate to each main screen from the sidebar | `shell.spec.ts` · navigates to each main screen from the sidebar |
| Switch the theme to dark and back | `shell.spec.ts` · switches the theme to dark and back to light |
| See the keyboard shortcuts and close with Escape | `shell.spec.ts` · lists the keyboard shortcuts and closes them with Escape |
| Focus search with `/` | `shell.spec.ts` · focuses the expense search with / |
| Open the expense editor with `N` | `shell.spec.ts` · opens the expense editor with N |
| Open settle up with `S` | `shell.spec.ts` · opens settle up with S |

### Dashboard

| Flow | Spec · test |
| --- | --- |
| Net position, one row per person, settle-up suggestions | `home.spec.ts` · shows the net position, one row per person and the settle-up suggestion |
| Open a person's balance explanation from a row | `home.spec.ts` · opens the friend page from a person row |
| Start settle up from a row suggestion | `home.spec.ts` · opens settle up for one person from the row suggestion |
| Show and hide settled friends | `home.spec.ts` · shows and hides the settled friends |
| First-run actions for a person with no data | `home.spec.ts` · shows the first-run actions for a person with no data |
| Phone: net position and bottom navigation | `home.spec.ts` · @mobile shows the net position and the bottom navigation on a phone |

### Groups and group settings

| Flow | Spec · test |
| --- | --- |
| List groups with kind, members and balance | `groups.spec.ts` · lists every group with its kind, member count and balance |
| Create a group with a name, kind, currency and new person | `groups.spec.ts` · creates a group with a name, kind, currency and a new person |
| Open a group with my position and its expenses | `groups.spec.ts` · opens a group with my position and its expense list |
| Simplified debts vs every-pair debts | `groups.spec.ts` · shows simplified debts for a simplifying group and every pair otherwise |
| Spending totals and charts per range | `groups.spec.ts` · shows the spending totals and charts for every range |
| Archive and unarchive a group | `groups.spec.ts` · archives a group and unarchives it again |
| Delete an empty group | `groups.spec.ts` · deletes an empty group |
| Phone: open a group from the bottom tabs | `groups.spec.ts` · @mobile opens a group from the bottom tabs |
| Rename the group and change kind and default currency | `group-settings.spec.ts` · renames the group and changes its kind |
| Toggle debt simplification | `group-settings.spec.ts` · toggles debt simplification and saves default weights |
| Save default split weights, then reset to equal | `group-settings.spec.ts` · toggles debt simplification and saves default weights |
| Add a member and remove them | `group-settings.spec.ts` · adds a member and removes them again |
| Copy and rotate the invite link | `group-settings.spec.ts` · copies and rotates the invite link |
| Leave a group | `group-settings.spec.ts` · leaves a group from its settings |

### Expenses

| Flow | Spec · test |
| --- | --- |
| Add an expense split equally, see it in the list and detail | `expenses.spec.ts` · adds an expense split equally and shows it in the list and detail |
| Split by exact amounts | `expenses.spec.ts` · splits by exact amounts |
| Split by percent | `expenses.spec.ts` · splits by percent |
| Split by shares | `expenses.spec.ts` · splits by shares |
| Split by adjustment | `expenses.spec.ts` · splits by adjustment |
| Split by itemized lines with tax and tip | `expenses.spec.ts` · splits by itemized lines with tax and tip |
| Record an expense paid by more than one person | `expenses.spec.ts` · records an expense paid by more than one person |
| Keep notes on the detail | `expenses.spec.ts` · keeps notes on the expense detail |
| Upload an image receipt | `expenses.spec.ts` · uploads an image receipt and shows it on the detail |
| Upload a PDF receipt | `expenses.spec.ts` · uploads a PDF receipt and links to it |
| Suggest a category from the description | `expenses.spec.ts` · guesses the category from the description |
| Add a comment, then delete it | `expenses.spec.ts` · adds a comment to an expense |
| History timeline | `expenses.spec.ts` · shows the expense history timeline |
| Edit an expense | `expenses.spec.ts` · edits an expense |
| Duplicate an expense | `expenses.spec.ts` · duplicates an expense |
| Delete with undo | `expenses.spec.ts` · deletes an expense with undo |
| Restore a deleted expense from search | `expenses.spec.ts` · restores a deleted expense from the search list |
| Add a direct expense with a friend | `expenses.spec.ts` · adds a direct expense with a friend |
| See the rate hint for a foreign amount and switch to the group's currency | `rate-hint.spec.ts` · converts the amount into the group's currency and switches to it |
| Phone: add an expense from the floating button | `expenses.spec.ts` · @mobile adds an expense from the phone's floating button |

### Item claims

| Flow | Spec · test |
| --- | --- |
| Claim a line with "I had this", watch the open-line count and my share change, unclaim it, claim one for a placeholder, and see the list pill follow | `item-claims.spec.ts` · claims a line, unclaims it, and claims one for a placeholder |
| Read who a line was claimed for in the expense history | `item-claims.spec.ts` · names the person a line was claimed for in the history |
| Edit an expense and keep its claims, with an unclaimed line in the editor | `item-claims.spec.ts` · keeps the claims when the editor saves the expense |
| Refuse to save a repeating expense with unclaimed lines, in the API's words | `item-claims.spec.ts` · refuses to save a repeating expense with unclaimed lines |
| Phone: claim a line from the expense detail | `item-claims.spec.ts` · @mobile claims a line from the expense detail |

### Search

| Flow | Spec · test |
| --- | --- |
| Search by text and see the empty state | `search.spec.ts` · searches expenses by text |
| Filter by group, person, kind and dates | `search.spec.ts` · filters by group, person, kind and dates |
| Include deleted expenses and restore one | `search.spec.ts` · shows deleted expenses and restores one |

### Friends

| Flow | Spec · test |
| --- | --- |
| List friends with balances and the balance explanation | `friends.spec.ts` · lists every friend with their balances and explains one of them |
| Add an existing member by email | `friends.spec.ts` · adds an existing member as a friend by email |
| Add a name-only placeholder | `friends.spec.ts` · adds a name-only friend as a placeholder |
| Remove a settled friend | `friends.spec.ts` · removes a settled friend |
| Send a reminder | `friends.spec.ts` · sends a reminder about an outstanding balance |
| Edit a placeholder's name and email | `friends.spec.ts` · edits a placeholder's name and email |

### Payments

| Flow | Spec · test |
| --- | --- |
| Record a payment with Other payment and move the balance | `payments.spec.ts` · records a manual payment and moves the balance |
| Edit and delete a recorded payment | `payments.spec.ts` · edits and deletes a recorded payment |

### Currency conversion

| Flow | Spec · test |
| --- | --- |
| Convert a group's balances and undo it | `conversions.spec.ts` · converts the balances of a group and undoes it |
| Restore a deleted conversion from the list | `conversions.spec.ts` · restores a deleted conversion from the expense list |
| Convert a friend's direct balance | `conversions.spec.ts` · converts the direct balance with a friend |
| See converted amounts and refuse a conversion without rates | `conversions.spec.ts` · shows converted amounts and refuses a conversion without rates |

### Activity

| Flow | Spec · test |
| --- | --- |
| Unread count, feed, and marking it read | `activity.spec.ts` · shows the unread count and marks the feed read |
| Open an expense from an activity row | `activity.spec.ts` · opens an expense from its activity row |
| Feed grouped by day | `activity.spec.ts` · shows the feed grouped by day |

### Agent authorization

| Flow | Spec · test |
| --- | --- |
| Approve a device code, then see the connection and disconnect it | `agents.spec.ts` · approves a device code, then disconnects the agent it connected |
| Allow a browser client and receive its code on the loopback URL | `agents.spec.ts` · allows a browser client and sends its code back to the loopback URL |
| Deny a browser client and receive `error=access_denied` | `agents.spec.ts` · denies a browser client with access_denied |
| See the agent connect snippets and the device link | `settings.spec.ts` · shows how an agent connects and where to approve a device |

### Settings

| Flow | Spec · test |
| --- | --- |
| Change the profile name and default currency | `settings.spec.ts` · updates the profile name and default currency |
| Stop a recurring expense | `settings.spec.ts` · stops a recurring expense |
| Import a Splitwise CSV with person mapping | `settings.spec.ts` · imports a Splitwise CSV into a group |
| Export the expense CSV | `settings.spec.ts` · exports the expense CSV |
| See how an agent connects and open the device page | `settings.spec.ts` · shows how an agent connects and where to approve a device |
| Delete an account, and see the other side keep its balance with "Deleted user" | `delete-account.spec.ts` · deletes a second person's account and keeps the balance they share |
| Start a new expense in a group after a member deleted their account | `delete-account.spec.ts` · a new expense leaves the deleted person out |
| Read the public deletion request page without signing in | `delete-account.spec.ts` · shows the public deletion request page |

### Policy and support pages

| Flow | Spec · test |
| --- | --- |
| Read the privacy policy, terms and support pages signed out, rendered on the server | `legal.spec.ts` · shows the three policy pages to a signed-out visitor |
| Reach each policy page from its footer and from the Settings footer | `legal.spec.ts` · links each policy page from the footer and from Settings |

### Invites and sign-up

| Flow | Spec · test |
| --- | --- |
| Join a group from an invite link | `join.spec.ts` · joins a group from an invite link |
| Claim a placeholder while joining | `join.spec.ts` · claims a placeholder when joining |
| See that I am already a member | `join.spec.ts` · shows when I am already a member |
| Invalid invite link | `join.spec.ts` · explains an invalid invite link |
| Offer the app to a phone and hide it on a desktop | `join.spec.ts` · offers the app to a phone and hides the offer on a desktop |
| Invite-only server refuses an uninvited email | `invited.spec.ts` · refuses an email that was not invited |
| Invite-only server lets an allow-listed email in | `invited.spec.ts` · lets an allow-listed email sign up |

### Email sign-in

| Flow | Spec · test |
| --- | --- |
| Sign up through email and reach onboarding | `email-sign-in.spec.ts` · signs up by email and opens onboarding |
| Connect email from Settings with a code delivered through Mailpit | `email-sign-in.spec.ts` · connects email from Settings sign-in methods |
| Sign in to the review account through email | `review-sign-in.spec.ts` · signs the review account in through email |
| Show an actionable error for a wrong review code | `review-sign-in.spec.ts` · shows a useful error for a wrong code |

### Phone

| Flow | Spec · test |
| --- | --- |
| Switch screens with the bottom tabs | `mobile.spec.ts` · @mobile switches screens with the bottom tabs |
| Record a settle-up payment from a group | `mobile.spec.ts` · @mobile records a settle-up payment from a group |

## Not covered, and why

| Flow | Why |
| --- | --- |
| Real Google sign-in and its callback | Needs a Google OAuth client and a real consent screen. The harness signs in through `LOCAL_AUTH_BYPASS`, which is the same session the callback creates. |
| The landing page's `?error=signup_closed` banner and **Open in the ChipIn app** card | Not written yet; the signed-out web app on `E2E_SIGNED_OUT_WEB_URL` can reach them. The rule behind the banner is covered in `invited.spec.ts`, and the card in `app/lib/open-in-app.test.ts`. |
| `/.well-known/*` discovery documents and `/auth.md` | They are documents for agents, with no screen to drive; the API tests cover their content. |
| The MCP endpoint itself (`/mcp`) | It is an agent API, not a web screen. |
| Restoring an already-deleted conversion from its detail sheet | The list restore and the detail's undo/restore call the same mutation; the list path is covered. |
| Recording a payment in a currency other than the default | The same form and endpoint as the covered payment; the currency selector is a plain select. |
| Camera capture | Mobile only, recorded in `mobile/README.md` "Platform differences". |

## Converted amounts

The FX stub answers both provider shapes the API reads: the Frankfurter shape for the currencies it
publishes and the currency-api shape for TWD, which Frankfurter omits. The harness points
`FX_FALLBACK_BASE_URL` at the stub's currency-api prefix, so every seeded row converts at the fixed
`2026-01-15` rates: the dashboard reads "Overall, you owe $741.86" with $1,166.52 owed and $424.66
owed to you, Alex Chen's row converts to about $460.65, Sam Rivera's to $371.21 and Priya Nair's JPY
and TWD row to $30.00. The suite asserts those amounts, and `conversions.spec.ts` also checks a
currency the stub does not publish (GBP), where the preview reports the rates as unavailable.
