# Store listing text

The words that go into App Store Connect and the Google Play Console, in one place, with the
count of every limited field. Copy each block exactly: `pnpm --filter mobile store:check` recounts
it and fails when a count below is stale or a limit is passed.

Two rules shaped the text. Each claim is true of this build — the file that backs it is named in
[basis](#basis-for-each-claim). And nothing suggests ChipIn moves money: it records what people
already paid.

## The pages these fields point at

| Field | Value |
| --- | --- |
| Support URL (both stores) | https://getchipin.app/support |
| Privacy policy URL (both stores) | https://getchipin.app/privacy |
| Account deletion URL (Google Play) | https://getchipin.app/delete-account |
| Marketing URL (App Store, optional) | https://getchipin.app |

All four pages exist in the web app: `web/app/routes/support.tsx`, `privacy.tsx`,
`delete-account.tsx` and the landing page `home.tsx`, routed in `web/app/routes.ts`.

## Category

**Finance**, in both consoles. ChipIn is a ledger: it sells nothing and it holds no money, so
the finance category fits without any of the questions a bank, a wallet or a brokerage answers.

## App name (6 of 30 characters)

Apple: 30 characters — [App Store Connect, App information](https://developer.apple.com/help/app-store-connect/reference/app-information/).
Google Play: 30 characters — [Play Console, store listing](https://support.google.com/googleplay/android-developer/answer/9859152).

```text
ChipIn
```

## Subtitle (27 of 30 characters)

App Store only: 30 characters —
[App Store Connect, App information](https://developer.apple.com/help/app-store-connect/reference/app-information/).

```text
Shared bills, kept straight
```

## Promotional text (119 of 170 characters)

App Store only: 170 characters —
[App Store Connect, platform version information](https://developer.apple.com/help/app-store-connect/reference/platform-version-information/).
It can be changed without a new review, so it carries the sentence about what the app does today.

```text
Write down who paid and who shared it. ChipIn works out who owes whom, in any mix of currencies, and keeps the receipt.
```

## Keywords (96 of 100 bytes)

App Store only: 100 bytes of comma-separated keywords, each longer than two characters, no app or
company names —
[App Store Connect, platform version information](https://developer.apple.com/help/app-store-connect/reference/platform-version-information/).

```text
expenses,shared,bills,split,balances,settle,owes,roommates,trip,receipts,currency,groceries,rent
```

## Short description (66 of 80 characters)

Google Play only: 80 characters —
[Play Console, store listing](https://support.google.com/googleplay/android-developer/answer/9859152).

```text
Write down shared bills, split them fairly, and see who owes whom.
```

## Full description (1784 of 4000 characters)

Both stores: 4000 characters, plain text —
[App Store Connect](https://developer.apple.com/help/app-store-connect/reference/platform-version-information/),
[Play Console](https://support.google.com/googleplay/android-developer/answer/9859152).
The same words go into both consoles.

```text
Someone paid for dinner. Someone else paid the rent. ChipIn keeps one shared list of who paid for what, and works out who owes whom: at home, on a trip, as a couple or among friends.

ADD AN EXPENSE
- Say what it was for, how much, and who paid. Two people can pay one bill.
- Split it six ways: equally, by exact amounts, by percent, by shares, by adjustment, or by item.
- Attach a receipt photo or a PDF, add a note, and let it repeat every week, every two weeks, every month or every year.

SEE WHO OWES WHOM
- Home shows one row per person: what you owe them, what they owe you, and the group the balance came from.
- A group page shows your position, its expenses, its balances and its totals.
- Add someone by name before they have an account. They stay a placeholder, and the history is waiting for them when they join.

SETTLE UP
- Pick a suggestion, or record a payment between any two people.
- Paid part of it? Record that part. A payment has its own date, note and currency.
- ChipIn records what happened. It does not move money: you pay each other the way you already do.

MANY CURRENCIES
- Each group keeps its own currency, and a single expense can be in another one.
- A converted total shows the date of the rates it used, and you can undo the conversion and restore it.

ALSO
- Comments and history on every expense.
- An activity feed with unread counts.
- Export your expenses as CSV, or import a CSV file that has one column for each person, and match the names first.
- Sign in with Google or with Apple.

RUN IT YOURSELF
ChipIn is open source under the MIT license. The app can point at your own ChipIn server over https and keep the ledger on hardware you control. The server at getchipin.app is the one we run.

No ads, no in-app purchases, and no tracking.
```

## App Review information

Not a store field and not counted. It is what a reviewer reads before opening the app.

- **Where it starts.** The app opens on the official server, `https://getchipin.app`. Nobody has to
  type an address; the connect screen offers **Continue**.
- **How to sign in.** Google; Sign in with Apple when the server has it enabled (iOS shows Apple's
  own sheet, Android opens the same browser hand-off as Google); or **Continue with email** using
  the review address given in App Store Connect. Enter the six-digit code provided
  in App Store Connect where App Store Connect asks for the password; no mailbox is needed and
  the code is not included in this listing.
- **What is in the account.** The ledger the review account is seeded with: three groups, other
  people with balances in several currencies, a receipt, a recurring rent and a conversion.
- **What cannot be bought.** Nothing. There is no purchase, subscription or ad anywhere in the app
  (`mobile/package.json`, `web/package.json`).
- **Deleting the account.** Settings → Delete account, which asks for the word DELETE to confirm.
  The public page at https://getchipin.app/delete-account says the same thing for someone who cannot
  sign in.

## Alt text

Google Play asks for alt text of at most 140 characters for each screenshot and graphic
([preview assets](https://support.google.com/googleplay/android-developer/answer/9866151)).

| Image | Alt text |
| --- | --- |
| `feature-graphic.png` | A $96 dinner receipt torn into three equal shares of $32, for You, Avery and Riley. |
| `01-home.png` | The Home screen lists three people and what each of them owes or is owed. |
| `02-group.png` | A group for an apartment shows its balances, its totals and its expenses. |
| `03-split.png` | A $96 grocery expense is split equally between three people, $32 each. |
| `04-currency.png` | A trip group shows expenses in yen with their approximate value in dollars. |
| `05-settle-up.png` | The Settle up screen records a payment that was already made to another person. |

## Basis for each claim

| Sentence | Where it is true |
| --- | --- |
| Groups, members and placeholders | `api/migrations/00001_init.sql` (`groups`, `group_members`), `users.created_by_user_id` |
| Six ways to split, several payers | `mobile/src/lib/expense-editor-state.ts` (`SPLIT_METHODS`), `api/internal/domain/split` |
| Receipt photo or PDF on an expense | `api/internal/gateway/receiptstore/impl.go`, `mobile/src/components/expense-editor/receipt-field.tsx` |
| Repeat weekly, every two weeks, monthly, yearly | `REPEAT_OPTIONS` in `mobile/src/lib/expense-editor-state.ts`, `recurring_schedules` |
| A converted total shows its rates date, and the conversion can be undone | `mobile/src/lib/conversion.ts`, `mobile/src/components/conversion/conversion-detail.tsx` |
| Comments and history on an expense | `expense_comments` and `activities` in `api/migrations/00001_init.sql` |
| Activity feed with unread counts | `mobile/src/app/(tabs)/activity.tsx`, `api/migrations/00001_init.sql` (`activity_recipients`) |
| CSV export, and importing a CSV file with one column for each person | `mobile/src/components/settings/export-section.tsx`, `import-section.tsx`, parsed by `api/internal/domain/splitwisecsv/parse.go` |
| Sign in with Google or Apple | `mobile/src/app/sign-in.tsx`, `api/migrations/00004_sign_in_identities.sql` |
| Your own server over https, and plain http on the local network | `mobile/app.config.ts` (`NSAllowsArbitraryLoads: false`, `NSAllowsLocalNetworking: true`), `plugins/with-network-security-config.js` (cleartext only to `localhost`, `127.0.0.1`, `10.0.2.2`); the connect screen accepts `http://` only for those hosts and `.local` names (`mobile/src/lib/server-url.ts`), and Android's policy refuses a `.local` host over http |
| Open source under the MIT license | `LICENSE` |
| No ads, purchases or tracking | `mobile/package.json`, `web/package.json`, `docs/store-privacy.md` |
| It does not move money | No payment provider is integrated anywhere: `api/go.mod`, `web/package.json`, `mobile/package.json` |
