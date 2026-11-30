# Mobile end-to-end suite

Maestro drives the real app, built natively and installed on a simulator or an
emulator, against the same stack the web suite uses: `e2e/up.sh` starts the API,
the web origin and the fake FX server, and every flow talks to that stack
through the app's own connect screen. No Metro, no Expo Go, no mocking inside
the app.

```bash
e2e/up.sh                     # API on 18080, web on 15173, fake FX on 18090
mobile/e2e/run.sh android     # or: mobile/e2e/run.sh ios
mobile/e2e/run.sh android mobile/e2e/flows/07-expense-detail.yaml
```

Each flow gets a fresh database: the runner calls `e2e/reset.sh` before every
file, so a flow never depends on what another flow left behind, and it can be
run on its own. Output lands in `mobile/e2e/.run/<flow>/`: the Maestro JUnit
report, screenshots and hierarchies for every failed step, the reset log and
the device log. CI uploads that directory with `e2e/.run/logs` when a job
fails.

## What the suite covers

| Flow | File | Android | iOS |
| --- | --- | --- | --- |
| Connect, sign out, sign in, change server | `01-connect.yaml` | ✅ | ✅ |
| Home: net position, per-currency rows, settle-up | `02-home.yaml` | ✅ | ✅ |
| Groups list, create a group, delete it | `03-groups.yaml` | ✅ | ✅ |
| Group balances, debts, totals charts | `04-group-balances.yaml` | ✅ | ✅ |
| Group settings: name, kind, currency, split, members, invite, archive | `05-group-settings.yaml` | ✅ | ✅ |
| All six split methods on one expense each | `06-expense-splits.yaml` | ✅ | ✅ |
| Expense detail: lines, notes, comments, history, edit, delete, undo | `07-expense-detail.yaml` | ✅ | ✅ |
| Search and every expense filter | `08-expense-search.yaml` | ✅ | ✅ |
| Convert a group balances, the undo alert, the conversion row and detail | `09-currency-group.yaml` | ✅ | ✅ |
| Convert a friend direct balance | `10-currency-friend.yaml` | ✅ | ✅ |
| A currency the first rates provider skips converts through the fallback | `11-currency-fallback.yaml` | ✅ | ✅ |
| Friends: add, detail, settle up, remind, remove | `12-people.yaml` | ✅ | ✅ |
| Join a group by invite link and by pasted token | `13-join.yaml` | ✅ | ✅ |
| Activity: the feed by day, and a row opens its expense | `14-activity.yaml` | ✅ | ✅ |
| Settings: profile, recurring, export share sheet, agent keys, server | `15-settings.yaml` | ✅ | ✅ |
| Home, group and expense detail in dark appearance | `16-dark.yaml` | ✅ | ✅ |
| Attach a receipt photo and open it again | `17-expense-receipt.yaml` | ✅ | ✅ |
| Delete the account, sign back in on an empty ledger | `18-delete-account.yaml` | ✅ | ✅ |

CI builds the app once per platform (a Release .app for the simulator, a
release APK for the emulator) and runs the flows in three shards per
platform, so one slow flow does not hold the rest. Every flow runs under a
hard timeout, and a run that passes its budget fails with its screenshots,
hierarchies and logs uploaded.

The CI build bakes the harness origin in as the app's default server
(`EXPO_PUBLIC_DEFAULT_SERVER_URL`), so a run starts on the connect screen with
"Continue" already pointing at the stack, the way a release build points at
getchipin.app. A local run without that variable types the address instead;
`subflows/connect.yaml` handles both.

Android and iOS expose the same React Native views differently: a tappable row
is one merged accessibility label on iOS ("Lisbon trip, 5 people, You are owed
€127.73") and separate text nodes on Android. An assertion on a row goes through
`subflows/row.yaml` (or `open-row.yaml`, `expense.yaml`, `line.yaml` and
`no-row.yaml`), which names the row by its `testID` and requires the person and
the amount in the same row. A bare amount or name elsewhere on the screen does
not satisfy it. Write `[$]` and `[.]` in those values: they are regexes.

A plain line that pairs a person with an amount needs `collapsable={false}`
beside its `testID`: React Native otherwise lifts the texts out of the view, and
no device then reports them as its descendants.

A row's name also stays in the list under a pushed screen, so wait for something
only the new screen has (`More group actions`, `Paid by`) after opening it.

Each flow runs once. There is no retry: a flow that passes on a second try has a
cause to find.

### Not covered, and why

- **Push notifications** are not sent by the harness: there is no APNs/FCM
  provider, so the notification path has nothing to assert.
- **Camera receipt capture** (`Camera` beside `Photos`) has no purpose in a
  headless runner: the emulator's virtual camera has no scene. The photo
  picker path stands in for it.
- **OAuth sign-in** is the web app's consent screen; the mobile app links out
  to a browser, which Maestro cannot drive here. The suite covers the local
  bypass and the token the server hands back.
- **Deep links from outside the app** (a real `https://` link tapped in
  Messages) need a second app to tap it; `openLink` opens the same URL scheme
  the app registers.
- **A second signed-in person** is now possible - the harness runs the API with
  `APP_ENV=test`, so `POST /test/auth/session` hands out a session for any
  seeded address - but no flow uses it yet: the invite link
  (`13-join.yaml`) covers the same joins from the app's side.

## Adding a flow

1. Drop `NN-name.yaml` into `flows/`. The runner picks it up in name order.
2. Start with `- runFlow: ../subflows/boot.yaml`, which connects the app to the
   harness, signs in and waits for Home.
3. Reach for a `text`/regex first. Add a `testID` to the component only when a
   control has no stable label, and keep that change in its own commit.
4. Read server state that the flow needs through `${API_URL}` and
   `${TEST_AUTH_SECRET}` in a `setup/<name>.sh`, which writes `setup.env` for
   the flow to read.
