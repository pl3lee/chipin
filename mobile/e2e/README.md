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

| Flow | File | Android |
| --- | --- | --- |

Android is the platform the suite is proven on: every flow in the table below is
green there, locally and in CI. The iOS job builds the app natively and runs the
same files, but it is blocked in CI by an upstream build failure, not by a flow:
`expo-modules-jsi@58.0.24` compiles its Swift package in Swift 6 language mode
and Xcode 26 on the GitHub image rejects `JavaScriptObject.swift:946`
("sending 'slot' risks causing data races"). Xcode 16 cannot build it either,
because the package's manifest asks for Swift tools 6.2. The iOS job is wired up
and will start exercising the flows as soon as Expo ships a fix; the flows use no
platform-specific selectors, so no flow change is expected to be needed.

| Flow | File | Android |
| --- | --- | --- |
| Connect, sign out, sign in, change server | `01-connect.yaml` | ✅ |
| Home: net position, per-currency rows, settle-up | `02-home.yaml` | ✅ |
| Groups list, create a group, delete it | `03-groups.yaml` | ✅ |
| Group balances, debts, totals charts | `04-group-balances.yaml` | ✅ |
| Group settings: name, kind, currency, split, members, invite, archive | `05-group-settings.yaml` | ✅ |
| All six split methods on one expense each | `06-expense-splits.yaml` | ✅ |
| Expense detail: lines, notes, comments, history, edit, delete, undo | `07-expense-detail.yaml` | ✅ |
| Search and every expense filter | `08-expense-search.yaml` | ✅ |
| Convert a group's balances, undo, conversion row and detail | `09-currency-group.yaml` | ✅ |
| Convert a friend's direct balance | `10-currency-friend.yaml` | ✅ |
| A currency with no rate explains itself | `11-currency-no-rate.yaml` | ✅ |
| Friends: add, detail, settle up, remind, remove | `12-people.yaml` | ✅ |
| Join by invite link and by pasted token | `13-join.yaml` | ✅ |
| Activity: unread state, mark read, open a row | `14-activity.yaml` | ✅ |
| Settings: profile, recurring, export share sheet, agent keys, server | `15-settings.yaml` | ✅ |
| Dark appearance across home, group and expense | `16-dark.yaml` | ✅ |
| Attach a receipt photo and open it again | `17-expense-receipt.yaml` | ✅ |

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
- **A second signed-in person** would need a session token for someone other
  than the local bypass user. The harness runs the API with
  `APP_ENV=development`, where `/test/auth/session` answers 404 on purpose, so
  the suite stays with one session and exercises the second person through the
  invite link instead (`13-join.yaml`).

## Adding a flow

1. Drop `NN-name.yaml` into `flows/`. The runner picks it up in name order.
2. Start with `- runFlow: ../subflows/boot.yaml`, which connects the app to the
   harness, signs in and waits for Home.
3. Reach for a `text`/regex first. Add a `testID` to the component only when a
   control has no stable label, and keep that change in its own commit.
4. Read server state that the flow needs through `${API_URL}` and
   `${TEST_AUTH_SECRET}` in a `setup/<name>.sh`, which writes `setup.env` for
   the flow to read.
