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

Android runs on a pull request and after a merge to `main`, only when the change touches the
mobile app, the API, the harness or the pnpm workspace (`mobile/**`, `api/**`, `e2e/**`,
`packages/**`, `patches/**`, `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, the
workflow itself). A `workflow_dispatch` runs it on any branch. iOS runs only on request and is not
verified green. The iOS column shows the flows written for both platforms.

`store/` holds a second flow that is not in this list: it walks the App Review ledger
(`e2e/reset.sh -review`) and takes the five raw Google Play screenshots. Only a `workflow_dispatch` with `store_screenshots=true` starts it, and the
runner clears the status bar and the light appearance first. See
[`../store/README.md`](../store/README.md).

`tour/` holds a third suite, also outside this list: it takes one PNG of every
screen in `src/app/` at five device profiles. It asserts only that each screen
arrived, so it is a picture of the app rather than a test. Only a
`workflow_dispatch` with `screen_tour=true` starts it. See
[Screen tour](#screen-tour) below.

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
| Convert a group balances, the undo toast, the conversion row and detail | `09-currency-group.yaml` | ✅ | ✅ |
| Convert a friend direct balance | `10-currency-friend.yaml` | ✅ | ✅ |
| A currency the first rates provider skips converts through the fallback | `11-currency-fallback.yaml` | ✅ | ✅ |
| Friends: add, detail, settle up, remind, remove | `12-people.yaml` | ✅ | ✅ |
| Join a group by invite link and by pasted token, and an invite that names another server (Cancel keeps the app where it was) | `13-join.yaml` | ✅ | ✅ |
| Activity: the feed by day, and a row opens its expense | `14-activity.yaml` | ✅ | ✅ |
| Settings: profile, recurring, export share sheet, agents, server | `15-settings.yaml` | ✅ | ✅ |
| Home, group and expense detail in dark appearance | `16-dark.yaml` | ✅ | ✅ |
| Attach a receipt photo and open it again | `17-expense-receipt.yaml` | ✅ | ✅ |
| Delete the account, sign back in on an empty ledger | `18-delete-account.yaml` | ✅ | ✅ |
| Splitwise CSV import: document picker, mapping, imported amounts | `19-import.yaml` | ✅ | ✅ |
| Activity of a second person: unread count, read on view, mark all read | `20-activity-unread.yaml` | ✅ | ✅ |
| Join a second person's groups: claim a placeholder, join as new | `21-join-second-person.yaml` | ✅ | ✅ |
| Multiple payers, a note, a comment added and deleted | `22-expense-payers.yaml` | ✅ | ✅ |
| The no-rate message, a direct conversion undone and restored, its activity | `23-currency-no-rate.yaml` | ✅ | ✅ |
| Group members: person, placeholder, removal; export of one group | `24-group-members.yaml` | ✅ | ✅ |
| First run: the introduction and its back button, About you and its back button, the notification offer, a first group, kill and reopen, Settings replay | `25-onboarding-android.yaml` | ✅ | — |
| Sign-in methods: the offered providers and the refused last disconnect | `26-sign-in-methods.yaml` | ✅ | ✅ |
| Agents: approve a device code, see the connection, disconnect it | `27-approve-device.yaml` | ✅ | ✅ |
| The group menu's share invite link opens the share sheet | `28-group-share.yaml` | ✅ | ✅ |
| The expense form's rate hint converts the amount into the group's currency | `29-rate-hint.yaml` | ✅ | ✅ |
| Item claims: an unclaimed line, the checklist, claim for another member, the row pill | `30-item-claims.yaml` | ✅ | ✅ |
| Notifications: the three switches and their rules, a preference saved and put back | `31-notifications.yaml` | ✅ | ✅ |

On Android, CI builds a release APK for the emulator and runs the flows in eight
shards, so one slow flow does not hold the rest. A shard is packed from the
measured wall time of every flow (the table in `run.sh`), longest first into the
emptiest shard, so 05-group-settings and 06-expense-splits never share one. Every
flow runs under a hard timeout, and a run that passes its budget fails with its
screenshots, hierarchies and logs uploaded. The shard times come from a warm APK
cache: the cache key includes the workflow file, so the first run after an edit
to it rebuilds the APK, about twelve minutes before a flow starts.

`mobile/e2e/ci/android-flows.sh` is what a shard runs. It boots its emulator
while `e2e/up.sh` starts the stack, installs the APK and the fixtures, runs the
shard, writes the device log to `mobile/e2e/.run/android-logcat.log` when a shard
fails, and kills the emulator when the flows are done.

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

A check that a row is gone scrolls the list to a fixed point before it looks, so
the row cannot hide off the screen: `top.yaml` for a heading or button above it,
`top-row.yaml` for the row that would sit beside it.

A plain line that pairs a person with an amount needs `collapsable={false}`
beside its `testID`: React Native otherwise lifts the texts out of the view, and
no device then reports them as its descendants.

A row's name also stays in the list under a pushed screen, so wait for something
only the new screen has (`More group actions`, `Paid by`) after opening it.

Each flow runs once. There is no retry: a flow that passes on a second try has a
cause to find.

### iOS, on request only

Start iOS by hand: `gh workflow run e2e-mobile.yml --ref <branch> -f ios=true` (add
`-f flows=01-connect,13-join` for a few flows). It needs five macOS runners.

Open risks on iOS, not explained yet:

- **Typed text loss**: after a slow first key press (1 to 3 s), the app kept only the
  first letter of the text ("S" of "Split equal", "k" of an invite token). The cause is
  not proven. `warm-keyboard.yaml` avoids the condition, so the suite can hide it.
- **Lost Back tap**: in one run the app did not react to a Back tap that UIKit received
  (flow 20).

Open risk on Android, not explained yet:

- **Lost tab tap**: the app sometimes did not react to a Groups tab tap that Maestro sent
  just after Home loaded, and the screen stayed on Home. `open-group.yaml` taps once more
  while Home still shows, so the suite can hide it.

### The iOS build

CI compiles the native iOS app only when `ci/ios-native-key.sh` gives a new key:
the Expo fingerprint, the lockfile, patches, plugins, app config, assets, build
script, Xcode, the runner image and the default server. A compile uses ccache.
With a known key, `ci/ios-repack.sh` puts the JS, assets and app config of the
checkout into the cached app. `ci/ios-verify.sh` then fails the job unless the app
holds the commit, assets and app config of the checkout, whichever way it was made.
The `fresh_native` input of the workflow compiles even when the key is known.

### Not covered, and why

- **Push notifications** are not sent by the harness: there is no APNs/FCM
  provider, so the notification path has nothing to assert. `31-notifications.yaml`
  covers the settings screen around them: the three switches and a saved preference.
- **Camera receipt capture** (`Camera` beside `Photos`) has no purpose in a
  headless runner: the emulator's virtual camera has no scene. The photo
  picker path stands in for it.
- **A finished sign-in method connect** needs Google's or Apple's own consent
  screen, which Maestro cannot drive here either. `26-sign-in-methods.yaml`
  covers the list and the refused last disconnect, and the API integration
  suite covers a finished connect through the fake providers.
- **Agent consent** (`/authorize`) is the web app's page, which an agent opens
  in a browser that Maestro cannot drive here. The app's own side of agent
  authorization is the device code, which `27-approve-device.yaml` approves
  end to end: its setup script registers a client and starts the device
  authorization through `/oauth2/*`, the flow enters the code by hand, and
  `scripts/redeem-device-code.js` then redeems it at the token endpoint the way
  an agent without a browser does, because the connection exists only after
  that request.
- **The QR scanner** needs a camera pointed at a QR code, which the emulator
  has no way to show; the flow types the code instead.
- **Deep links from outside the app** (a real `https://` link tapped in
  Messages) need a second app to tap it; `openLink` opens the same URL scheme
  the app registers.
- **The unread dot on one activity row**: the screen marks the rows it shows as
  read after one second, which is less than one Maestro lookup can take.
  `20-activity-unread.yaml` asserts the unread count instead.
- **The unread badge on the iOS tab bar**: iOS reports the tab as one label
  without its badge, so the flow asserts the badge on Android only.
- **A matching sign-in that claims a placeholder by email** happens on the
  server at sign-in; the suite covers the claim from an invite.
- **The content of the exported CSV**: the share sheet shows its name only.
- **The address in a shared or copied invite** is not read from the platform
  sheet or the clipboard; the flow asserts that the sheet opens and that the
  copy is confirmed.

## Adding a flow

1. Drop `NN-name.yaml` into `flows/`. The runner picks it up in name order. A flow that
   belongs to one platform only is named `NN-name-android.yaml` or `NN-name-ios.yaml`, and the
   runner skips it on the other one instead of running a placeholder that proves nothing.
2. Start with `- runFlow: ../subflows/boot.yaml`, which connects the app to the
   harness, signs in and waits for Home.
3. Reach for a `text`/regex first. Add a `testID` to the component only when a
   control has no stable label, and keep that change in its own commit.
4. Put server state that the flow needs in `setup/NN-name.py`, which the runner
   starts after the reset. `setup/harness.py` signs a second person in through
   `POST /test/auth/session`; `write_env` hands `INVITE_TOKEN` and `PASTE_TOKEN`
   to the flow, and `run.sh` forwards `USER_CODE`, `DEVICE_CODE` and `CLIENT_ID`
   the same way. A flow script reads those by name (`scripts/redeem-device-code.js`
   calls the API with `API_URL`, which every flow gets). A setup script may
   reseed through `e2e/reset.sh` — it gets `E2E_DATABASE_URL` for that — and must
   fail when the reset does; `setup/25-onboarding-android.py` is the example.
5. Call `subflows/warm-keyboard.yaml` before the first `inputText` or `eraseText`
   of the flow, after the tap on the field.

## Screen tour

`screen_tour=true` replaces the flow shards with five screenshot legs, one
per profile. Each leg starts its own emulator, clears the app's stored state, and
walks every route the app has: the connect screen and all four onboarding
steps of a fresh install, the five tabs, a group, an empty group, the expense
editor with its panels and pickers, an expense detail and its editor, the search
results, settle-up, a friend, both join screens, the conversion screens, every
settings subpage, and the sign-in screens after signing out.

| Profile | AVD | Appearance | Font scale |
| --- | --- | --- | --- |
| `small-light` | `small_phone` | light | 1.0 |
| `small-bigfont` | `small_phone` | light | 1.3 |
| `large-light` | `pixel_7_pro` | light | 1.0 |
| `large-dark` | `pixel_7_pro` | dark | 1.0 |
| `tablet-light` | `pixel_tablet` | light | 1.0 |

```bash
gh workflow run e2e-mobile.yml --ref <branch> -f screen_tour=true
gh run watch
gh run download <run-id> -n screen-tour-large-light -D /tmp/tour/large-light
```

Each leg uploads `screen-tour-<profile>`: the PNGs, numbered in route order so
the set sorts like the app, and an `index.md` that names the route file behind
each one. `raw/` keeps the Maestro output of every flow.

Only Android takes the tour. The screenshots come from the emulator CI already
builds the APK on, and the appearance, font scale and status bar there are the
runner's to set. `tour/run.sh` can drive a local emulator the same way, but
nothing outside CI needs to run it.

```bash
E2E_TOUR_PROFILE=small-bigfont mobile/e2e/tour/run.sh
```

How it hangs together:

- `run.sh` sets the appearance with `cmd uimode night` and the font scale with
  `settings put system font_scale`, enters SystemUI's demo mode for a clean
  status bar, and clears the app so the first screens are the ones a new person
  sees.
- It seeds the App Review ledger with `e2e/reset.sh -review -needs-onboarding`,
  then `seed.py` adds the two groups the ledger does not carry: an empty one for
  the empty state, and one with a EUR balance so the conversion preview has
  something to show. `seed.py` also looks up the group, expense, conversion,
  friend and invite ids and writes them to `seed.env`, which the runner exports
  into every flow as `GROUP_SUNSET`, `EXPENSE_DETAIL`, `INVITE_TOKEN` and the
  rest.
- Each flow in `flows/` starts with `launchApp` and reaches a screen with
  `openLink` (`chipin://expense/${EXPENSE_DETAIL}`), which is the same path the
  app hands an invite link to. A flow therefore fails on the screen it cannot
  reach, and the flows after it still run.
- `takeScreenshot: NN-route-state` names the file. Adding a screen means adding
  the step and one line of the table at the bottom of `run.sh`; a missing
  screenshot fails the leg.
