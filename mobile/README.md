# ChipIn mobile

The Expo app for ChipIn. A store build opens on the official server and signs
people in with one tap; anyone can point it at their own server instead, and the
app remembers the address. It covers the same product as the web app in `web/`.

- Expo SDK 58 (React Native 0.88) with Expo Router and TypeScript
- TanStack Query for data
- Orval generates the typed API client from `../api/openapi/openapi.json`
- `expo-network` reports the online state the queries refetch on
- Money is integer minor units plus an ISO 4217 currency code, never a float

## Quick start

Install [mise](https://mise.jdx.dev) and run `mise install`, which installs the versions `mise.toml`
pins: Go 1.26, Node 22.18 or newer and pnpm 10.32.1. Install Docker with Compose too, or install
all four by hand. `mise install` does not put the tools on your PATH: activate mise in your shell
with `mise activate` (see the [mise docs](https://mise.jdx.dev/getting-started.html)) or prefix
commands with `mise exec --`, as in `mise exec -- pnpm dev:phone`.

1. `pnpm dev:phone` starts PostgreSQL, Redis, the API, the web dev server and Metro, and fills in
   the address on the app's connect screen.
2. Install Expo Go on the phone and scan the QR code Metro prints.
3. Tap **Continue** on the connect screen.

`pnpm dev:phone --android` builds and installs the development app on a connected Android device or
emulator instead of opening Expo Go.

The phone must be on the same network as the computer. [Test on your phone](#test-on-your-phone)
covers `DEV_HOST`, Tailscale, the second user and the database the run uses.

## Features

- **Home** — your net position in your default currency, one row per person with a
  balance, a settle-up suggestion per row, and settled friends behind a link.
- **Groups** — create a group, then its expense list, balances and totals, and
  settings: name, kind, default currency, default split, members, the invite link
  through the share sheet, archive and delete.
- **Expenses** — add and edit with any of the six split methods, multiple payers,
  notes, a receipt photo or PDF, comments and history, and delete
  with undo. Search filters by group, person, category, kind (expenses, payments,
  conversions) and dates.
- **Item claims** — the lines of an itemized group expense read as a checklist on its detail
  screen: the whole row claims or unclaims the line for me with a light haptic, a long press
  opens a **Claim for…** sheet for another member, and a muted "Unclaimed" and a count of the
  open lines sit above them while the payers carry what nobody has claimed. A sticky line under
  the checklist holds my share so far, incl. tax and tip, and it moves with each claim. A list
  row of such an expense carries a small accent pill "2 to claim" until every line is taken. The
  editor saves a group line with no people, says who carries it, and refuses a repeating expense
  with an unclaimed line, as the API does.
- **Currency** — converted totals (`≈ CA$12.34` with the rates date) on balances,
  friends and groups, an approximate converted amount on expenses in another
  currency, and a rate hint under the expense form's amount (`Use €32.00 in EUR`) that switches the expense to the group's currency in one tap.
  Preview, confirm and undo a conversion of a group's balances or a friend's
  direct balance to one currency; the recorded conversion shows in the expense
  list and in activity, and opens its own detail with undo and restore.
- **People** — friends with their balances, why a balance exists, settle up with a
  suggestion or a manual payment, reminders, add and remove friends, and joining a
  group from an invite link or token.
- **Activity** — the feed grouped by day with unread state and count, an All / From others
  filter, a "New since your last visit" block that stays unread until you leave the tab,
  mark read or mark all read, and a tap opens the expense, group or person behind the entry.
- **First run** — an introduction of three pages, then the name and default currency with the
  phone's currency already chosen and a notification switch, then a first group, a first friend,
  or a look around. Skipping the introduction or About you leaves a Finish setting up card on
  Home. The phone's
  back button walks the pager back and leaves the app from its first page. Leaving the flow records
  the completion on the device and sends it in the background, and a call that did not get through
  is sent again at the next start. Settings keeps **Show introduction** to play the introduction
  again.
- **Settings** — profile (name and default currency), recurring schedules,
  Splitwise CSV import with a person mapping step, CSV export through the share
  sheet, agents (the MCP endpoint with copy and share, the Claude Code, Claude
  Desktop and Cursor snippets that carry no key, a device code to approve with
  the receipt camera or by typing it, and the connected agents with their access
  and a disconnect), the server address, changing the server, signing out, and
  deleting your account:
  a destructive row opens the delete screen, where typing DELETE confirms it; the
  app then clears its stored token and returns to sign-in with "Your account was
  deleted."

### Platform differences

Features ship on web and mobile together (see [`AGENTS.md`](../AGENTS.md)). These are the
deliberate exceptions:

- **Introduction as a pager** — mobile only. The app has no landing page, so its first run opens
  on its own three-page introduction, and Settings keeps a **Show introduction** row to play it
  again. On web the landing page is the introduction and only the last two steps live at
  `/welcome`, so web's Settings has no such row: there is no introduction to replay. The app also
  starts the default currency on the phone's locale, which a page served by the server does not
  read for a signed-in person.
- **Floating Add expense pill** — mobile only. Home floats a labelled **+ Add expense** pill at
  the bottom right above the tab bar; web's narrow layout keeps its icon-only floating **+**
  (labelled **Add expense** in the desktop sidebar), so web needs no second labelled button.
- **Notification switch on About you** — mobile only. The first-run card's "Notify me when
  someone adds an expense" switch can only ask for a phone permission, and web has no push, so
  web's About you is the same screen without the switch.
- **Leaving a half-finished flow without the server** — the app keeps the completion in SecureStore
  under the person's id and sends it at the next start; web lets that person into `/app` through an
  HttpOnly cookie and retries the call at the next page load. The two stores are the clients' own,
  so neither form is shared.
- **Theme switch** — web only. The app follows the system light or dark setting.
- **Group charts** — web only. The app shows a category list, because it has no chart
  library.
- **Agent consent** — web only. An agent opens `/authorize` in a browser, so the
  consent page has no mobile counterpart; the app approves the device code a
  client without a browser shows, and lists the connections it can end.
  `chipin://device?user_code=…` opens that approval with the code already in it.
- **Pasting an invite link** — mobile only. The app has a paste form with its
  server preview for links people copy out of messages; web has no paste form
  because invite links open directly in the browser, so web needs no equivalent
  screen.
- **Editing a failed invite link** — mobile only. When a pasted link fails to
  load, the app offers **Edit invite link** so the text can be fixed before
  trying again; web has no paste form (links open directly), so its failed
  invite keeps **Go to your groups**. A tapped (not pasted) dead link in the
  app also keeps **Go to your groups**.
- **Open in the ChipIn app** — web only. A phone browser showing an invite hands it to the app
  with `chipin://join/<token>?server=<origin>`; the app has no other app to hand off to. The app
  side is the "Invite from another server" confirmation in `docs/UX.md`.
- **Receipt camera and share sheet** — mobile only. The web app uploads files and copies links.
- **Claim buttons on item lines** — mobile only. The item claims card carries **Claim my items**
  (a picker whose Save applies the ticked changes in one batch) and **Claim for someone else**,
  because claiming on a phone is by whole-row tap or long-press. Web claims per row (the row
  checkbox for yourself, a per-row menu for someone else), so it needs neither button.
- **Connecting Apple from Settings** — the app keeps Apple's own sheet on iOS, which proves the
  identity to Apple before the app hands the credential to the server; Android has no Apple sheet,
  so it takes the browser the way Google does. Both come back through the app's own
  `chipin:` scheme with one result word, while web lands back on `/app/settings`.
- **Server choice** — mobile only. The web app is served by its own ChipIn server, so it has no
  address to choose and always talks to the one that served it. The app's connect screen, the
  `/v1/server` check and the default server per build have no web counterpart.
- **Push notifications** — mobile only. A phone is where a person notices money they owe; the web
  app already shows the unread badge on its Activity link, and Web Push would add a service worker
  and browser permission flow for a person who has the app open anyway. So the web app has no
  notification settings either: the preferences only steer pushes.
- **Public deletion request page** — web only. The store listing links to a URL
  (`https://getchipin.app/delete-account`), and a page that deletes an account needs the session
  the app itself holds. The app has the delete flow natively under Settings.
- **Session replay recorder** — mobile only, and only in verified built apps. Replay uses
  the native `@posthog/react-native-plugin` module through the SDK's manual start/stop
  APIs, and a build records only when `EXPO_PUBLIC_CHIPIN_VERIFIED_NATIVE_REPLAY=true` was
  set for that build after verifying the native masking and screen transitions against a
  test collector; standard builds never record and hide the consent switch. Expo Go has no
  such module and records nothing, and the web app replays through its own browser recorder
  instead. Source map uploads are likewise mobile-build-only and opt-in
  (see "Source map uploads" below); no build embeds a telemetry destination.
- **iOS end-to-end runs** — a native Release build on macOS 26 with Xcode 26.4.1, the
  toolchain Expo builds SDK 58 with. Xcode 26 rejects `expo-modules-jsi`'s Swift 6
  code ("sending 'slot' risks causing data races"), so `patches/` carries Expo's own
  fix for it; Expo Go is not used, so the suite exercises the same bundle users get.

## Store listing

What App Store Connect and Google Play take is in [`store/`](store/README.md): the store text with
the count of every limited field, the age rating, content rights and export compliance facts, the
five Play screenshots, and the steps for the iPhone screenshots, which need a person with one phone.
The data answers are [`../docs/store-privacy.md`](../docs/store-privacy.md).

- `pnpm --filter mobile assets:render` redraws every icon, splash and store image from the SVG
  sources in `assets/src` and `store/src`.
- `pnpm --filter mobile store:compose` sets each raw picture in `store/raw` under its caption.
- `pnpm --filter mobile store:check` proves the sizes, the alpha channels, the Play icon's colour
  type, the adaptive icons' safe circle and the counts in the store text; CI runs it on every pull
  request, and then renders the images again and fails if the sources and the committed PNGs differ.

The app is iPhone only in version 1 (`supportsTablet: false`, [`app.config.ts`](app.config.ts)):
nobody has checked the layouts on an iPad, and Apple lets an app add iPad later but never remove it.

## Requirements

- Go 1.26, Node 22.18 or newer and pnpm 10.32.1, the versions `mise.toml` pins and `mise install`
  installs. `pnpm dev:phone` checks them and stops with the fix when one is missing or does not
  match: Go older than `api/go.mod`, Node older than 22.18, pnpm not major 10.
- Docker with Compose
- The Android emulator from Android Studio, or a phone with Expo Go. A development build
  (`--android`) needs Android Studio and its SDK, in `ANDROID_HOME`.
- A running ChipIn server. During development the web dev server is the origin:
  it proxies `/v1/*` to the API and serves the `/auth/mobile/*` sign-in routes.

Install dependencies from the repository root:

```bash
pnpm install
```

## Run on the Android emulator

1. Start an emulator from Android Studio's Device Manager.
2. Run `pnpm dev:phone --android` (or `pnpm dev:phone:android`). It starts the API, the web dev
   server and Metro as `pnpm dev:phone` does, then builds the development app with Gradle and
   installs it on the running emulator. It needs Android Studio and its SDK, in `ANDROID_HOME`.
3. On the connect screen enter the web dev server as seen from the emulator:

   ```
   http://10.0.2.2:5173
   ```

   `10.0.2.2` is the emulator's name for the host loopback. When `DEV_WEB_PORT` names another
   port, enter that port.

`pnpm dev:phone` opens the app in Expo Go on the emulator instead: press `a` in the Metro terminal,
because Expo Go is installed there. Both paths create the second user; see
[Test on your phone](#test-on-your-phone).

The stack runs with `LOCAL_AUTH_BYPASS=true`, so the discovery route answers `local-bypass` and
the app takes the session from an anonymous `/v1/me` response. No Google credentials are needed.

## Test on your phone

`pnpm dev:phone` starts the whole stack for a phone in one command. It:

1. checks Go against `api/go.mod`, Node against 22.18 and the pnpm major version against
   `package.json`, and stops with the fix when one is missing or does not match;
2. installs the JavaScript dependencies with `pnpm install --frozen-lockfile`;
3. starts PostgreSQL and Redis from `api/docker-compose.yml` on ports 54329 and 63799;
4. creates its database if this is the first run, then runs `make migrate-up` and `make seed` in
   `api/` against it;
5. starts the API with live reload on port 8080 and the web dev server on `0.0.0.0:5173`, both
   with `LOCAL_AUTH_BYPASS=true`;
6. starts Metro on port 8081 in the foreground, with the connect screen's server address filled
   in. `--android` and `--ios` build the development app instead; see
   [Development builds](#development-builds).

Steps:

1. Install Expo Go from the App Store on the phone.
2. Run `pnpm dev:phone` in the repository root, and keep that terminal open: Metro prints the QR
   code there and takes the keys.
3. Wait for the `[dev-phone] ready` block. It names the server for the app, the second user and
   the database (`Database <name>`), and it warns that the local auth bypass is open to the
   network.
4. Open the app: scan the QR code with the Camera app, or type the `exp://<host>:8081` address
   from the ready block in Expo Go.
5. Tap **Continue** on the connect screen. The script filled in `http://<host>:5173`.

Expo Go needs no Expo account and no access to the maintainers' Expo project: it loads the bundle
from this computer. If the app does not load:

- On iPhone, Expo Go asks for Local Network access the first time. Allow it, or turn it on in
  Settings > Expo Go > Local Network.
- A firewall on the computer, for example ufw, must allow the web port (5173) and the Metro port
  (8081).

The phone and the computer must be on one network. Guest or isolated Wi-Fi blocks traffic between
the phone and the computer. The script uses the computer's LAN address for
the server and for the bundle. The stack serves the local auth bypass on that network (the web dev
server listens on `0.0.0.0:5173`), so anyone on the same network or tailnet can act as Dev User:
that is what the ready block's warning says, so use a trusted network. `DEV_HOST` names another
address; with both machines on one Tailscale tailnet, that address works from anywhere:

```bash
DEV_HOST=$(tailscale ip -4) pnpm dev:phone
```

`DEV_API_PORT`, `DEV_WEB_PORT` and `DEV_METRO_PORT` move the three ports from their defaults of
8080, 5173 and 8081. Two runs at once still collide on them, so give the second run its own.

The database is per checkout, inside the same `chipin-api-postgres` container. The main checkout
uses `chipin`; a linked git worktree uses `chipin_<worktree directory name>`, lowercased with every
character outside `[a-z0-9]` as `_`. The script creates and seeds that database on the first run
there, and Redis stays shared. `DEV_DATABASE` overrides the name, for example `DEV_DATABASE=chipin`
to work on the main checkout's data from a worktree. Worktree names that differ only in punctuation,
or past 63 bytes, map to the same database; set `DEV_DATABASE` to keep them apart. The ready block
prints the name. To reseed one worktree's database:

```bash
DATABASE_URL='postgres://chipin:chipin@localhost:54329/<db>?sslmode=disable' make -C api seed-reset
```

[`e2e/up.sh`](#an-isolated-stack) is still the way to a fully isolated stack, with its own
containers.

### Development builds

`pnpm dev:phone` opens the app in Expo Go. `pnpm dev:phone --android` starts the same stack, then
runs `expo run:android` to build the development app with Gradle and install it on the connected
device or emulator. It needs Android Studio and its SDK, in `ANDROID_HOME`. `pnpm dev:phone --ios`
builds and installs the development app on an iOS simulator with `expo run:ios`, and needs macOS
and Xcode.

A development build runs what Expo Go cannot:

- the `chipin://` scheme, so sign-in and invite links come back into the app;
- Apple's native sign-in sheet, as it ships;
- push notifications. A build without `EAS_PROJECT_ID` skips registration, so a local development
  build registers nothing.

It also keeps working when the Expo Go in the store moves to a newer SDK than this repository's,
because the development app carries its own native code.

`expo-dev-client` is a dependency, so a plain `pnpm --filter mobile start` now targets a development
build. Add `--go` for Expo Go. The `development` EAS profile sets `developmentClient: true`, so an
EAS development build is a development client too; that build needs the EAS project, so maintainers
make it.

**iOS without a Mac.** A contributor without a Mac tests iOS in Expo Go on an iPhone, which covers
the screens, the data and most flows. A local iOS development build needs Xcode. An EAS cloud build
of the `development` profile needs a paid Apple Developer membership, your own EAS project
(`EAS_PROJECT_ID`, `EXPO_OWNER`) and a bundle identifier other than `app.chipin.mobile`, which
`app.config.ts` fixes today. For a check that needs the native iOS app, ask a maintainer to run the
[`e2e-mobile`](../.github/workflows/e2e-mobile.yml) workflow with `ios` set on your branch: it
builds the Release app on a macOS runner, runs the Maestro flows on a simulator and uploads
`ios-app` and any failed shard (`maestro-ios-*`).

### The second user

The script turns on the App Review sign-in for this stack and creates one account. It shows as
"App Review" and has sample data of its own. The script also makes it claim Dev User's placeholder
**Priya Nair**, through the group's invite link, so the two people share a group and its expenses.

| What | Value |
| --- | --- |
| Email | `friend@chipin.local` (`DEV_FRIEND_EMAIL`) |
| Password | `chipin-friend` (`DEV_FRIEND_PASSWORD`) |
| Placeholder it claims | `Priya Nair` (`DEV_FRIEND_CLAIMS`) |

Sign in as that person with the **App Review sign-in** link on the app's sign-in screen, or at
`/app-review` on the web app. To switch users on the phone, sign out in Settings, then use that
link. The route behind it is
`POST /v1/auth/review/session {email,password}`, which answers `session_token`; send that as
`Authorization: Bearer <token>`. A request with no credential still acts as Dev User.

### Stop the stack

Press Ctrl-C to stop everything. A run in the background outlives its terminal, so stop it by
name:

```bash
pnpm dev:phone:down
```

PostgreSQL and Redis keep running for the next run; `cd api && make down` stops them. The logs
are in `.dev-phone/logs/`. A rerun is safe: the script stops the earlier run first, and the
second-user step does nothing once the account shares a group.

### An isolated stack

`e2e/up.sh` starts a second stack with its own ports (`E2E_API_PORT` 18080, `E2E_WEB_PORT`
15173), a production build of the web app and a fresh tmpfs database that it reseeds on each run.
It does not hot-reload, so it suits a parallel run or a branch to try without touching the dev
stack. Its review account is `review@example.com` / `app-review-password`, and it shares nothing
with Dev User. Point a phone at it:

```bash
REACT_NATIVE_PACKAGER_HOSTNAME=<host> pnpm --filter mobile exec expo start --lan --go --port 8082
```

`--port 8082` keeps this Metro off port 8081, which belongs to `pnpm dev:phone`, and `--go`
opens the app in Expo Go. On the connect screen enter `http://<host>:15173`, where `<host>` is the
computer's LAN or tailnet address.
`e2e/reset.sh` reseeds that stack, and [`../e2e/README.md`](../e2e/README.md) lists every
variable.

Expo Go brings its own manifest and accepts plain http, and so does a development build. A preview
or production build accepts it only where the section below allows it.

## Set a server

The first launch shows **Connect to your server**. A store or preview build
starts on the official server: the screen shows its host and a **Continue**
button, and a **Use my own server** link reveals the address field. A
development build starts on the empty field.

The app contacts nothing until the person taps **Continue** or **Connect**. That
tap asks `GET <origin>/v1/server` — one JSON body, cacheable for five minutes
(see [`../docs/SPEC.md`](../docs/SPEC.md)) — before the sign-in hand-off:

| Outcome | What the screen says |
| --- | --- |
| the official server does not answer, or answers 5xx during a deploy | "ChipIn is unavailable right now. Try again." with **Retry**; the address field stays hidden |
| another server does not answer, or answers 5xx | "Could not reach this server. Check the address and try again." |
| any other non-200 answer, a body that is not JSON, or `service` is not `chipin` | "This address is not a ChipIn server." |
| `api_version` older than `MIN_SERVER_API_VERSION` (1) | "This server runs an older ChipIn version. Ask its owner to update it." |
| success | the server is remembered and the sign-in screen opens |

`service` is what makes the check ChipIn-specific: a captive portal or a proxy
also answers 200. An invite-only server (`signup_mode` `invited`) says so on the
sign-in screen, and existing accounts still sign in.

Normalization is forgiving:

- `chipin.example.com` becomes `https://chipin.example.com`
- `https://chipin.example.com:8443/app?tab=groups` becomes
  `https://chipin.example.com:8443` (path, query, hash and trailing slash drop)
- `http://192.168.1.20:5173` stays plain http; a development build warns that
  traffic is not encrypted, a release build refuses it (below)

The origin and the session token are stored with `expo-secure-store`; no other
storage holds either. **Settings** shows the origin and the signed-in person,
and offers **Sign out** and **Change server**. Changing the server signs out,
clears all cached query data and returns to the connect screen with the address
field open, so the new address goes through the same check.

## Default server and HTTPS in release builds

`app.config.ts` reads one build input, `APP_VARIANT`, which `eas.json` sets per
profile, and writes `extra.buildKind`, `extra.defaultServerUrl`, the iOS ATS
settings and the Android cleartext settings from it. A build is a release build
when the kind is `preview` or `production`.

| Profile | `APP_VARIANT` | Default server | Plain http |
| --- | --- | --- | --- |
| `development` | `development` | none (empty address field) | anywhere |
| `preview` | `preview` | `https://getchipin.app` | only on this device |
| `production` | `production` | `https://getchipin.app` | only on this device |

`EXPO_PUBLIC_DEFAULT_SERVER_URL` overrides the default server for any profile,
which is how a release build gets pointed at the e2e stack. A profile that omits
it keeps its own default, and it may not be empty (`eas.json` rejects that). A
release build with no override ships `https://getchipin.app`.

A release build reaches only https servers, plus plain http towards the device
itself. The connect screen refuses an `http://` address whose host is not
`localhost`, `127.0.0.1`, `10.0.2.2` or a `.local` name with "Use an https://
address. Plain http is allowed only for servers on this device." The native
policy backs that up:

- **iOS**: `NSAllowsArbitraryLoads: false` and `NSAllowsLocalNetworking: true`.
- **Android**: `usesCleartextTraffic: false` and a network security config that
  permits cleartext only to `localhost`, `127.0.0.1` and `10.0.2.2`,
  written by `plugins/with-network-security-config.js`.

A development build keeps `NSAllowsArbitraryLoads: true` and
`usesCleartextTraffic: true`, because a self-hosted origin is not known at build
time.

**Decision: a store build supports self-hosted servers over https, not a LAN
server over plain http.** On iOS a `.local` name still works through
`NSAllowsLocalNetworking`; Android's network security config permits only the
three loopback hosts, so a server on a LAN needs a TLS certificate (Caddy on
`getchipin.app` shows one way) to reach a store build. The alternative — a
wildcard cleartext exception for private ranges — would put a session over an
unencrypted LAN and is what App Review asks about. Development builds keep plain
http for the emulator and phone-on-the-LAN flows above.

## Sign-in

- **local-bypass** servers (local development) show no sign-in screen on first
  connect. The app calls `/v1/me` without an Authorization header, reads the
  session token from the `Authorization: Bearer …` response header, stores it,
  and sends it on every later request. After an explicit sign-out, the sign-in
  screen offers **Continue**.
- **Google**, and **Apple** on Android, sign in through the browser with PKCE
  S256: a 64-character verifier, a SHA-256 challenge from `expo-crypto`, and a
  random state. The app opens
  `<origin>/auth/mobile/start?provider=google` (or `provider=apple`) with
  `expo-web-browser`, checks the returned state, and exchanges the code at
  `<origin>/auth/mobile/token`. The web app seals one code for the app and
  only decides which provider start to forward to; old app builds that send no
  provider get Google.
  `Linking.createURL("sign-in")` makes the redirect `chipin://sign-in` in
  development and production builds. It returns to the existing sign-in route,
  which shows a short finishing state while the app exchanges the code; an
  unregistered path such as `chipin://auth` would land on Expo Router’s
  unmatched-route screen.

  In Expo Go the redirect is `exp://…` (or `exps://…`). The web server only
  accepts those when it runs with `MOBILE_EXPO_GO_REDIRECTS=true`; this is a
  development-only setting because any Expo Go app could receive the code.
  Builds using the `chipin` scheme need no flag, and local-bypass servers never
  use a provider redirect at all.

  **Sign in with Apple** appears on both platforms when `/v1/server` lists `apple`
  in `auth_providers` (a server with the `APPLE_*` settings does). iOS uses
  Apple's native sheet and posts the identity token, code, hashed nonce and the
  first-authorization name to `POST /v1/auth/apple/mobile`. Android has no
  Apple sheet, so it takes the browser handoff above with `provider=apple` and
  draws Apple's button itself; the server verifies the same web flow.

  When the server is invite-only (`signup_mode` `invited`), the sign-in screen
  shows one muted line, "This server is invite-only. You need an invite to create
  an account." An invite link opened while signed out
  (`chipin://join/<token>`, with an optional `server=<origin>` that may point the app at
  another server first, see "Invite from another server" in `docs/UX.md`) is kept: the start
  URL carries it as
  `invite=<token>` so the server's sign-up rule accepts the new account, and
  the app opens the join screen once the session exists. A handoff that comes
  back with `error=signup_closed` shows the invite-only message on this screen.

Any 401 from the API deletes the token and returns to sign-in while keeping the
server address.

## Scripts

| Command | What it does |
| --- | --- |
| `pnpm --filter mobile start` | Metro and the Expo dev server for a development build; add `--go` for Expo Go |
| `pnpm --filter mobile android` | Metro, opening the installed development build on an Android device or emulator; `--go` for Expo Go |
| `pnpm --filter mobile ios` | Metro, opening the installed development build on an iOS simulator (macOS only); `--go` for Expo Go |
| `pnpm --filter mobile api:generate` | Regenerate the Orval client from the OpenAPI file |
| `pnpm --filter mobile assets:render` | Redraw the icons, splash screens and store images from their SVGs |
| `pnpm --filter mobile store:check` | Check the image sizes and alpha channels, the Android safe circle and the store text counts |
| `pnpm --filter mobile typecheck` | `tsc --noEmit` |
| `pnpm --filter mobile lint` | Typecheck and Biome |
| `pnpm --filter mobile test` | Vitest for the server check, the address rules, money parsing and the rest of `src/lib` |

`pnpm dev:phone` starts the stack and the app together; `--android` and `--ios` build the
development app instead. See [Test on your phone](#test-on-your-phone).

## Release builds

`eas.json` has three profiles. Each sets `APP_VARIANT`, the build kind
`app.config.ts` reads for the network policy and the default server. The `development` profile
sets `developmentClient: true`, so its build is a development client like the one
`pnpm dev:phone --android` installs; see [Development builds](#development-builds).

| Profile | Output | Default server | Network policy |
| --- | --- | --- | --- |
| `development` | Internal development client (APK) for development devices | none | plain http anywhere |
| `preview` | Internal APK or ad-hoc IPA for testing a release build | `https://getchipin.app` | https, plus plain http on this device |
| `production` | App Bundle and App Store IPA, `autoIncrement` | `https://getchipin.app` | https, plus plain http on this device |

A release goes through `.github/workflows/mobile-release.yml`. It starts in one
of two ways:

- **A tag** `mobile-v<version>`, where `<version>` is the `version` field of
  `mobile/package.json`. Pushing it builds both platforms with the `production`
  profile and submits them.
- **A dispatch**, with `platform` (`all`, `ios`, `android`), `profile`
  (`preview`, `production`) and `submit` (a boolean, off by default). A dispatch
  runs from `main` only, and `submit` with `preview` is refused. `all` starts
  separate iOS and Android jobs; each waits for environment approval, so approve
  both jobs together.

```bash
git tag mobile-v0.1.0   # after bumping "version" in mobile/package.json
git push origin mobile-v0.1.0
```

The ref, tag and input checks run once before either build: a dispatch from any
ref other than `refs/heads/main`, a run whose commit is not on `origin/main`, a
tag that does not name the version in `mobile/package.json`, and a `preview`
build asked to submit all fail with a message that names what is wrong. Each
platform job then checks its own settings, so one platform can fail while the
other builds and submits. The rules live in `mobile/scripts/release-guard.mjs`,
and `pnpm --filter mobile test` covers each one; the YAML only passes values in.
Each platform job fails with a message naming a missing `EXPO_TOKEN`, project id
or account; the iOS job also names a missing App Store Connect key id, issuer id
or `.p8` key for TestFlight, and the Android job names a submit profile that
would publish to a public Play track.
Both jobs check out the commit the run is for, so a tag that moves mid-run does
not change what is built.

A submit that includes iOS does more than `eas submit`: after the build, a second
step adds the build to the external TestFlight group **Public testers** and
submits it for Beta App Review, because EAS itself adds only the internal group.
`mobile/scripts/testflight-publish.mjs` waits for Apple to process the build,
then makes both calls with the App Store Connect key from step 9 below.

Each iOS run uploads its signed IPA as the `ChipIn-ipa-<attempt>` artifact for
7 days unless its provisioning profile lists devices, as an ad hoc build such
as preview does. An ad hoc IPA lists the testers' device IDs, and artifacts in
a public repository are readable by anyone signed in to GitHub. A CI preview
iOS run proves the build only. To install a preview on a device, run a preview
build by hand on EAS using the commands in [The EAS CLI](#the-eas-cli).

If `eas submit` fails, do not use **Re-run job**: it builds again and takes a
new build number. First check the submission on [expo.dev](https://expo.dev) and
the build in App Store Connect. If the upload did not reach Apple, download the
run's `ChipIn-ipa-<attempt>` artifact. From a checkout of the release commit,
export `EAS_PROJECT_ID` and `EXPO_OWNER` as in [The EAS CLI](#the-eas-cli), and
log in to EAS with `npx eas-cli@27.11.0 login` or set `EXPO_TOKEN`. Then, from
`mobile/`, submit it:

```bash
export EAS_PROJECT_ID=<project id> EXPO_OWNER=<account>
npx eas-cli@27.11.0 submit --platform ios --profile production --path "$HOME/Downloads/ChipIn.ipa" --non-interactive
```

Then run `testflight-publish.mjs` by hand from the repository root with the
build number from the build-number step in the `ios` job log:

```bash
ASC_KEY_ID=<key id> \
ASC_ISSUER_ID=<issuer id> \
ASC_API_KEY_P8="$(cat AuthKey_<KEYID>.p8)" \
IOS_BUILD_NUMBER=<build number> \
TESTFLIGHT_GROUP="Public testers" \
node mobile/scripts/testflight-publish.mjs
```

If the build and submit succeed and only **Send the iOS build to public testers**
fails, do not use **Re-run job**; run `testflight-publish.mjs` by hand with the
build number from the build-number step, using the command above.

These checks catch a mistake; they are not a barrier. GitHub runs the workflow
file of the tagged commit, so whoever can push a `mobile-v*` tag can push one
whose workflow has no check at all. Step 4 below is the real limit: a reviewer
on the environment, and a tag ruleset that only lets the release people create
those tags.

One release runs at a time. GitHub keeps a single pending run per group, so a
second release waits for the first and a third replaces the waiting second one;
a running release is never cancelled. Cancelling Android does not stop its EAS
build.

The Android job allows 360 minutes, GitHub's maximum, because the EAS queue can
be longer than that. If it stops first, the build continues at
[expo.dev](https://expo.dev); read its page before restarting. The iOS job stops
its local build when the job stops. If the `ios` job stops before **Submit iOS**,
start again: the skipped build number does no harm, and App Store Connect accepts
gaps. If it stops during **Submit iOS**, check the submission on
[expo.dev](https://expo.dev) before starting again.

iOS builds run on GitHub's `macos-26` runner with `eas build --local`. They are
free for a public repository and do not count against the Expo build limit.
Android builds run on EAS. EAS holds signing credentials and remote build
numbers for both platforms, and still submits both builds.

### Versions

- The marketing version has one source, `version` in `mobile/package.json`.
  `app.config.ts` reads it, and the tag must equal `mobile-v` plus it. Bump it in
  a normal pull request to `main`, then tag.
- Build numbers stay remote: `cli.appVersionSource` is `remote` and the
  `production` profile sets `autoIncrement`, so EAS stores `ios.buildNumber` and
  `android.versionCode` and bumps them, starting at 1 for the first build.
  `autoIncrement` does not touch the marketing `version`; it comes from the app
  config
  ([app versions](https://docs.expo.dev/build-reference/app-versions/#remote-version-source)).
- `preview` does not increment and is not submitted: it is an installable build
  for trying a release.

### Where a build lands

- **iOS**: TestFlight, in the external group **Public testers** and submitted for
  Beta App Review. The release to App Store review is a separate, manual step in
  App Store Connect.
- **Android**: a draft release on the Play `internal` track
  (`submit.production` in `eas.json`). A person completes the rollout in the Play
  Console, which is also what the first release needs while the app is a draft
  there (step 12 below).

Nothing in the pipeline releases a build to the App Store or to a Play production
track: publishing to the public, or rolling out an internal Play release, is a
person acting in the console. That is also why the guard refuses any other Play
track. Public testers install the iOS build only after Apple approves it for
external testing.

### No EAS Update, for now

Without EAS Update there is one delivery path, so every installed version is a
store build that went through review and no runtime version has to be managed.

### The EAS CLI

The workflow installs `eas-cli@27.11.0`, pinned exactly and outside the app's
dependencies; the `cli.version` range in `eas.json` is satisfied by it. Run the
same version by hand, from `mobile/` as the workflow does: EAS takes the git
repository around the app directory
([monorepos](https://docs.expo.dev/build-reference/build-with-monorepos/)). This
machine is Linux, so a hand-run iOS build still needs the EAS cloud. A build run
by hand needs the project id and account:

```bash
export EAS_PROJECT_ID=<project id> EXPO_OWNER=<account>
npx eas-cli@27.11.0 build --profile preview --platform android
npx eas-cli@27.11.0 build --profile preview --platform ios
```

With neither set the config has no `extra.eas.projectId` and no `owner`, which is
what a local run, the tests and CI use.

`pnpm --filter mobile test` runs `eas.json` through `@expo/eas-json`, the
validator inside the CLI and one version with it, so the CLI refuses nothing CI
waved through. The two versions move together, and a test checks that they do.

## Set up once

Nothing below belongs in this repository: no credential is committed, in
`eas.json` or anywhere else, and the only secrets the workflow reads are
`EXPO_TOKEN` and `ASC_API_KEY_P8`. Do it in this order.

1. **Accounts.** An Apple Developer Program membership, a Google Play Developer
   account, and an Expo account that owns the project.
2. **The Expo project.** `cd mobile && npx eas-cli@27.11.0 login`, then
   `npx eas-cli@27.11.0 init`. `app.config.ts` is a dynamic config, so `eas init`
   cannot write into it: it creates or links the project, then warns and prints
   the `extra.eas.projectId` it would have added. Keep the project id and the
   account name from that output, or read both on the project's page on
   [expo.dev](https://expo.dev).
3. **GitHub variables.** Repository variables `EAS_PROJECT_ID` (the project id)
   and `EXPO_OWNER` (the account name). They are not secrets: the project id is
   in every build's manifest.
4. **The `mobile-release` environment, and who may tag.** This is the part that
   actually holds. Settings → Environments → New environment, then:
   - limit its deployment branches and tags to `main` and `mobile-v*`
     ([deployment branches and tags](https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments#deployment-branches-and-tags)),
     so a run from any other ref cannot reach its secret;
   - add yourself under **Required reviewers**
     ([required reviewers](https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments#required-reviewers)),
     so every release waits for a person even when the workflow's own checks
     pass. Both are available in a public repository on GitHub Free.

   Then Settings → Rules → Rulesets → New tag ruleset for `mobile-v*` with the
   **Restrict creations** rule, and the people who may release in its bypass
   list
   ([rulesets](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/about-rulesets),
   [Restrict creations](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/available-rules-for-rulesets#restrict-creations)),
   so a release tag can only be created by someone you chose. Rulesets are
   available in public repositories on GitHub Free.
5. **The access token.** Create an Expo access token
   ([programmatic access](https://docs.expo.dev/accounts/programmatic-access/)),
   for a robot user of the owning account if possible, so it does not depend on
   one person. Add it to that environment as the secret `EXPO_TOKEN`.
6. **The EAS environment variables.** Add `EAS_PROJECT_ID` and `EXPO_OWNER` as
   **plain text** variables to the `production` and the `preview` environments,
   on the project's **Environment variables** page or with
   `eas env:set --name EAS_PROJECT_ID --value <id> --environment production --visibility plaintext`.
   The `preview` and `production` profiles name their environment (`environment`
   in `eas.json`). This second copy is not redundant: EAS evaluates
   `app.config.ts` again on its builder, where the runner's environment does not
   exist, and Expo's answer to whether CI variables reach a build is no
   ([FAQ](https://docs.expo.dev/eas/environment-variables/faq/),
   [usage](https://docs.expo.dev/eas/environment-variables/usage/#using-environment-variables-with-expo-build)).
7. **iOS credentials.** `npx eas-cli@27.11.0 credentials --platform ios` and let
   EAS generate the distribution certificate and the provisioning profile; they
   live on Expo's servers
   ([managed credentials](https://docs.expo.dev/app-signing/managed-credentials/)).
   A `preview` iOS build is ad hoc, so it needs registered devices first:
   `npx eas-cli@27.11.0 device:create` adds one, and the profile EAS generated
   for `preview` picks it up on the next build
   ([ad hoc
   distribution](https://docs.expo.dev/build/internal-distribution/#ios-ad-hoc-distribution)).
   A `preview` build for `android` needs nothing extra.
8. **Android credentials.** `npx eas-cli@27.11.0 credentials --platform android`
   and let EAS generate the keystore, which is the upload key for App Signing by
   Google Play. Keep a copy somewhere safe outside the repository.
9. **An App Store Connect API key**, so `eas submit` never prompts. Create the
   key yourself in App Store Connect: **Users and Access** → **Integrations** →
   **App Store Connect API**, with the **App Manager** role or higher
   ([API key types](https://docs.expo.dev/submit/ios/#choose-an-api-key-type)).
   Apple allows one download of the `.p8` file, so keep it. Upload the key to
   EAS with `npx eas-cli@27.11.0 credentials --platform ios` → **App Store
   Connect: Manage your API Key** → **Set up your project to use an API Key for
   Expo Submit**, and name it **ChipIn EAS**. Give the same key to the workflow:
   its **Key ID** and **Issuer ID** as repository variables `ASC_KEY_ID` and
   `ASC_ISSUER_ID`, and the contents of its `.p8` file as the secret
   `ASC_API_KEY_P8` of the `mobile-release` environment.
10. **A Play service account key**: follow
    [creating a Google Service Account key](https://expo.fyi/creating-google-service-account),
    then assign it under **Credentials → Android → Service credentials** in the
    Expo dashboard. A non-interactive `eas submit` uses the key assigned to the
    app and fails without one
    ([submit Android](https://docs.expo.dev/submit/android/#prerequisites)).
11. **The app in both consoles.** Create it in App Store Connect and in the Play
    Console with the identifiers from `app.config.ts` (`app.chipin.mobile` for
    both). This repository sets the App Store Connect app id as
    `submit.production.ios.ascAppId` in `mobile/eas.json`, because a
    non-interactive submit needs it
    ([submit iOS](https://docs.expo.dev/submit/ios/#use-other-cicd-services)), and
    the release check refuses an iOS submit without it. It is a change to commit,
    not a secret: point it at another app when the identifier changes.
12. **The first Play release.** The Expo docs do not ask for a manual first
    upload: `eas submit` creates the app's first release on the internal testing
    track once the app exists in the Play Console
    ([first-time submission](https://docs.expo.dev/submit/android/#first-time-submission)).
    Google Play refuses a release that is not a draft while the app itself is
    still a draft ("Only releases with status draft may be created on draft
    app", [tracks](https://developers.google.com/android-publisher/tracks)), and
    the app stays a draft until the store listing, the content rating and the
    rest of the Play setup are done. That is why `submit.production.android` in
    `eas.json` says `"releaseStatus": "draft"`: a submit saves a draft release on
    the internal track, and a person opens the Play Console and completes the
    rollout. **After the first release has gone out**, change `releaseStatus` to
    `"completed"` in the same file so later submits roll out on the internal
    track by themselves; leaving it out means the same thing, because EAS sends
    `completed` by default
    ([releaseStatus](https://docs.expo.dev/eas/json/#releasestatus)). The answers
    for Play's **Data safety** form and Apple's privacy questionnaire are in
    [`../docs/store-privacy.md`](../docs/store-privacy.md).
13. **Android certificate fingerprints.** Nothing in this repository needs one
    today: Google sign-in on Android uses the browser flow with PKCE, so there is
    no Google Cloud Android OAuth client, and the app opens `chipin://` links
    rather than App Links, so there is no `/.well-known/assetlinks.json`. When
    something does need it, use the **App Signing** certificate's SHA-256 from
    Play Console → App integrity, not the upload key's: Google Play re-signs the
    app.
14. **Export compliance.** Nothing to answer: `ITSAppUsesNonExemptEncryption:
    false` in `app.config.ts` tells App Store Connect the app uses no encryption
    beyond the TLS the OS provides, so no TestFlight build waits for **Missing
    Compliance**
    ([TestFlight](https://docs.expo.dev/submit/testflight/)). The key is a legal
    statement about the app and every library it links, so changing it is the
    same kind of change as adding a dependency.
15. **The external TestFlight group and Test Information.** In App Store
    Connect, create an external group named **Public testers**: the release
    looks it up by that exact name and stops when it is missing. Fill in
    **Test Information** as well, with the beta app description, the feedback
    email, the Beta App Review contact and sign-in details for the review
    account, or Apple refuses the review submission.

With all of that in place, a release is a tag: bump `version` in
`mobile/package.json` on `main`, then `git tag mobile-v<version>` and push it.

## Telemetry, diagnostics and crash reports

The connected server controls telemetry through the `telemetry` object in
`/auth/mobile/discovery`; see [`../docs/TELEMETRY.md`](../docs/TELEMETRY.md). A server that
announces nothing (or reports `off`) starts nothing, and a self-hosted server's answer is the
only destination this app ever reports to: there is no project key, fallback host or stored
target in the app. Older builds stored a PostHog target in SecureStore; current builds delete
that legacy record on launch and never store a destination, so telemetry starts only from
fresh discovery and fails closed when discovery cannot be reached.

`src/telemetry/` holds the integration:

- `report.ts` posts operational diagnostics and product events to the active server's own
  `POST /v1/telemetry` with the captured session token (direct fetch, never through the API
  mutator, never retried). Slow requests (at least 1000 ms), failures, auth failures and
  receipt-upload failures are classified by `diagnosticEvents` in `@chipin/core/telemetry`;
  a report whose server changed while its request was in flight is dropped. Transport failure
  is swallowed so it can never break the app. First Run completion
  (`onboarding_completed`) and settle-up starts (`settle_up_started`) are reported exactly
  once per scope.
- `client.ts` creates a `posthog-react-native` client only for a PostHog provider, in memory
  (`persistence: "memory"`) so no queue or identity survives a server switch, with every SDK
  automatic capture off (lifecycle, touch, console, native crashes, geoip). One app-level
  handler pair reports unhandled JS errors and promise rejections through
  `sanitize.ts`: only a stable error class and stack frames reduced to function name, file
  basename and position, plus the server's release and environment. Messages, URLs, tokens and
  custom fields never cross. For an OTLP provider, exceptions go through the relay as
  `unexpected_error` instead. Teardown is synchronous in `session/lifecycle.ts`, before any
  server change, sign-out or account deletion proceeds.
- Masked session replay (`replay.ts`, `consent.ts`) uses
  `@posthog/react-native-plugin` (3.x, the SDK's preferred plugin; the deprecated
  `posthog-react-native-session-replay` package is gone) through the SDK's manual
  `startSessionRecording()` / `stopSessionRecording()` APIs, never `enableSessionReplay`.
  It records only while signed in, only on the home and main Settings tabs, never while a
  modal sheet is mounted, and only with explicit consent scoped to (server, person, device,
  destination host and project token) — consent resets whenever the destination changes.
  Slow stored reads can never undo a newer choice, and consent writes persist in order.
  While discovery is still pending the destination is unknown: consent stays
  unbound and the stored choice is left untouched until matching discovery
  restores it. Native replay additionally requires a verified build, with
  `EXPO_PUBLIC_CHIPIN_VERIFIED_NATIVE_REPLAY=true` set at build time after the
  native collector masking and screen transitions were checked against a test
  collector; standard builds fail closed (no recording, no consent switch, no
  replay-only SDK). Plus the server's sample drawn once per session. The SDK config masks all text inputs,
  images and sandboxed views, and captures no touches, console output or network telemetry.
  The installed plugin's Android and iOS code both read `captureTouches` from that config, so
  no touch coordinates are recorded. Builds without the native replay module (Expo Go)
  record nothing and start cleanly: the plugin's TurboModule lookup is lazy and the SDK
  catches its absence. Verified against posthog-react-native 4.90.1: its native recorder
  is a process singleton whose owner the SDK clears only on shutdown (which drains queues
  this app discards instead). The app therefore fails closed: the first project to record in a launch owns the
  recorder for that launch, a second server never starts recording until the app restarts,
  and a replay-only server creates no SDK and identifies nobody until consent and sampling
  allow recording. Settings shows the
  **Share masked session replays** switch only when the server advertises a replay rate
  in a verified build; it
  names the destination host, the masked surfaces, the sample and how to revoke.

Nothing carries a name, an email address, an amount, a note, a receipt or a path. Native
crash collection is off: the native SDKs persist their own queues, which cannot be discarded
synchronously on a server switch from JS, so isolation cannot be proved there.

### Source map uploads (opt-in, operator-run)

Default builds upload nothing. A release build uploads Hermes source maps only when the
build environment sets `CHIPIN_UPLOAD_SOURCEMAPS=true`, which adds the installed
`posthog-react-native/expo` plugin in `app.config.ts` with `uploadNativeSymbols: false`.
The plugin carries no host, project or credential values. The operator supplies them on the
builder, for example as EAS environment variables or a dotenv file named by
`CHIPIN_POSTHOG_DOTENV_FILE` (a path only, relative to the project root):

- `HOG_PERSONAL_API_KEY`, `HOG_PROJECT_ID` and `HOG_HOST` (or the `POSTHOG_CLI_*`
  equivalents the CLI reads), pointing at the operator's own PostHog-compatible host.
- `posthog-cli` (0.16 or newer; `hog` is used when installed) on the builder's `PATH`,
  authenticated for that project. The release maps bind through the SDK's app version and
  namespace, so keep the build's version ahead of any earlier upload.

Without the opt-in the plugin is absent and EAS builds neither upload maps nor need the CLI.

## API client

`pnpm --filter mobile api:generate` first regenerates
`packages/core/src/generated/model` (the only model folder) with Orval via
`mobile/orval.config.ts`, and then writes only `src/generated/api/client.ts`;
app code imports the types from `@chipin/core/generated/model`. The custom fetch in
`src/api/mutator.ts` adds the origin and bearer token from the session store,
and renews a local-bypass session from an `Authorization` response header. A 401
ends the session through the handler `SessionProvider` registers: the mutator
cannot import `src/session/lifecycle.ts` because the lifecycle removes this
phone's push device through the generated client, which imports the mutator. Do
not edit the generated files.

CI regenerates this client in the `mobile-lint` job and fails when
`mobile/src/generated` differs. Run `pnpm --filter mobile api:generate` after an
API change and commit its output in the same pull request.

## Push notifications

`src/notifications/` holds this mobile-only feature: the permission ask on the first-run
Notifications step and again after the first action that involves other people, the Expo push token
registered with `PUT /v1/me/push-devices` at every start and every return to the foreground while
permission holds, its removal when the session ends (Sign out, Change server, Delete account, or a
token the server no longer accepts, where only the local record can go), the banner and the
refreshed activity queries for a push that arrives while the app is open, the route a tap opens,
and the icon badge from the unread count. Settings keeps the three switches. A build without
`EAS_PROJECT_ID` (a local development build) has no project to ask for a token, so it registers
nothing.

Delivery belongs to the Expo project, not to this repository:

- **iOS:** upload the APNs key under `eas credentials` → iOS → Push Notifications.
- **Android:** needs two things, neither of them set up yet: the Firebase client config
  (`google-services.json`, named by `android.googleServicesFile` in `app.config.ts`) in the build,
  and the FCM V1 service-account key on the Expo project. Without both Android gets no token, and
  the app skips registration silently. Android push is not configured yet; it is planned with the
  Android release.

## Data freshness and pull to refresh

`src/api/query-environment.ts` tells TanStack Query what only a phone knows: `onlineManager`
follows `expo-network` and `focusManager` follows the `AppState` "change" event, so
reconnecting or coming back to the app refetches what went stale
([React Native guide](https://tanstack.com/query/latest/docs/framework/react/react-native)).
It starts once, from the root layout.

Every query a screen starts passes `subscribed: useScreenSubscribed()`, so a hidden screen keeps
its data but stops fetching, and subscribing again when the screen is in front refetches it when
stale. Queries in a navigator layout (the tab bar's unread count) and queries outside a navigator
screen (the root layout's session bootstrap) keep their options.

A pull to refresh runs through `usePullToRefresh` (`src/lib/use-pull-to-refresh.tsx`), which
hands back three things: `control`, the screen's finished `<RefreshControl>` for `Screen`'s
`refresh` or a list's `refreshControl`; `scrollKey`, the key for the scroll view that holds it;
and `retry`, the same refetches without the pull. The spinner appears only for a pull, never for a
background refetch or a **Retry** on an error notice.

`scrollKey` changes only when the screen lost focus during a pull, or within 1000 ms of one
settling, and `scrollKey` keys the scroll view itself, never the control on its own. iOS adds a
top content inset to the scroll view while a `UIRefreshControl` refreshes or animates its end and
keeps it when the control goes away in that state
([source](https://github.com/facebook/react-native/blob/v0.88.1/packages/react-native/React/Fabric/Mounting/ComponentViews/ScrollView/RCTPullToRefreshViewComponentView.mm)),
so remounting only the control left the content pushed down after a pull, a tab switch and a
return. Remounting the scroll view drops the inset, and it also stops a spinner that was
mid-animation when the screen left the window. A normal tab switch keeps the key, so the scroll
position survives it; `src/lib/pull-to-refresh.ts` holds that rule.

## Sheets and native presentations

Every bottom sheet is a `BottomSheetModal` (`src/components/bottom-sheet-modal.tsx`), which
keeps its own timings and reduce-motion decision: the `Modal` is transparent with no animation of
its own, the backdrop fades where it is while the panel slides up from the bottom edge, 250ms eased
out on the way in and 200ms eased in on the way out, and with reduce motion enabled only the
opacity moves. The dimming layer itself takes no touches; the backdrop button, labelled with
`backdropLabel` (**Close** by default), fills only the space above the panel, so a tap on the
dimmed area closes the sheet instead of landing under the panel. A sheet hands that component its
panel as children and keeps its own styles, keyboard padding and safe-area handling, and its
`visible={false}` keeps the modal mounted until the exit animation ends. While it leaves, the
sheet takes no touches, so a tap that lands on it reaches the screen behind. Do not set
`animationType` on a sheet: `Modal`'s own slide drags the backdrop along with the panel.

iOS presents one view controller at a time, so a second native presentation — an alert, the share
sheet, another `Modal` — started while a `Modal` is still dismissing is dropped.
`src/lib/sheet-presses.ts` holds what a sheet row does about it: `createSheetPresses` holds the
pressed row's action and runs it once the sheet is gone. On iOS that moment is `Modal.onDismiss`,
which fires only after the dismissal finished
([Modal](https://reactnative.dev/docs/modal#ondismiss)); on every other platform it is the end of
the exit animation, because no such callback comes. `BottomSheetModal` owns one instance and gives
its rows `useSheetAction()`, which closes the sheet and then runs the action, and the first row
pressed wins: later presses are ignored until the sheet opens again. Every row that closes the
sheet to open something runs through it: the group menu (`ActionSheet`) and the friend page's
`Sheet` for **Convert direct balance**, **Edit details** and **Remove friend**. Convert direct
balance only pushes, but to a modal route (`/convert`), which presents a view controller of
its own, so the push waits for the dismissal like an alert does.

A `Modal` declared inside another `Modal` instead presents from the inner one's own view
controller: React Native 0.88.1 walks up the view hierarchy to the nearest one
(`RCTModalHostViewComponentView.mm:158`). That is why the approve-a-device sheet keeps its QR
scanner among its children rather than next to the sheet, where the scanner would be presented
from the screen's view controller while it already presents the sheet.

## Layout

```
src/app/                 Expo Router screens (connect, tabs, group, expense, settings)
src/telemetry/           discovery-driven telemetry: relay, SDK client, replay consent
src/api/                 custom fetch, query client, API errors
src/components/          shared UI: text, money, buttons, fields, avatars, lists
src/generated/api/       Orval client (generated); types in `@chipin/core/generated/model`
src/lib/                 money, server URL, dates, people, activity copy
src/session/             SecureStore state, begin/end session, discovery, PKCE, sign-in actions
src/theme/               receipt-paper palette and typography
```

Expo Router bundles every file under `src/app/` into the app, so tests live outside it. A Biome
rule refuses `vitest` imports there.

## Shared chrome

One component per piece of chrome, so a screen never draws its own:

- **`ScreenHeader`** (`src/components/header.tsx`) is every screen's title row. It is 44dp tall
  whatever it holds, so the content under a tab's title starts at the same height on every tab. A
  pushed screen puts the back chevron before the title, and its subtitle lines up under the title
  text rather than under the chevron.
- **`HeaderAction`** (`src/components/header-action.tsx`) is the action on the right of that row:
  an ink Ionicons at 24pt in a 44dp target, the `ellipsis-horizontal` menu included, or the text
  form a modal form's **Cancel** takes.
- **`SectionLabel`** (`src/components/section-label.tsx`) is the label above a section: muted, the
  `small` face, sentence case, 8dp above what it names.
- **`ListCard`** (`src/components/list-card.tsx`) is the card that holds a list of rows, with a
  divider between rows. A loaded list and its skeleton both use it.
- **`TextLink`** (`src/components/text-link.tsx`) is a quiet text button for a list's
  show-and-hide line ("Show 3 settled friends"): muted, no underline, a full 44dp target.

## Loading skeletons

A screen that waits for data shows a skeleton of the content it will show, so nothing moves when
the data arrives:

- **Same frame.** A skeleton keeps the real layout: the same sections in the same order, the same
  cards, dividers, paddings, gaps, avatars, icons, and trailing amounts. Rows that share one card
  with dividers stay in one card; a row that has a 40dp avatar has a 40dp circle. A loaded
  section label, header or summary card has its skeleton too. A screen header whose subtitle
  comes from loading data keeps the subtitle line (`ScreenHeader subtitleLoading`).
- **Same height.** Each line of text is a `SkeletonText` of the variant the real line uses. It
  reserves the line height of that variant, so a skeleton row is as tall as a loaded row with
  one-line values.
- **Next to the real component.** A row or card exports its skeleton from its own file
  (`ExpenseRow` and `ExpenseRowSkeleton`) and builds both from the same layout constants, so the
  two cannot drift apart.
- **Typical count.** A list shows about as many rows as fill the first screen of typical data.
  Rows past the bottom edge are clipped, so they do not move anything.
- **Static.** Skeleton shapes do not animate. They are hidden from screen readers.
- **One query, one region.** A region shows its skeleton until every query it reads has
  resolved, and a skeleton never shows beside the content it stands in for.

The primitives (`SkeletonText`, `SkeletonBlock`, `SkeletonCircle`) live in
`src/components/skeleton.tsx`. Shared controls export their own: `ButtonSkeleton`,
`TextFieldSkeleton`, `GroupKindIconSkeleton`. Skip a skeleton only for app start, which shows
`LoadingScreen`.

## Checks

```bash
pnpm --filter mobile lint
pnpm --filter mobile test
cd mobile && npx expo export --platform android
```

The last command builds the JavaScript bundle without a device or an EAS build.
