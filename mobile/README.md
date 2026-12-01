# ChipIn mobile

The Expo app for ChipIn. A store build opens on the official server and signs
people in with one tap; anyone can point it at their own server instead, and the
app remembers the address. It covers the same product as the web app in `web/`.

- Expo SDK 58 (React Native 0.88) with Expo Router and TypeScript
- TanStack Query for data
- Orval generates the typed API client from `../api/openapi/openapi.json`
- Money is integer minor units plus an ISO 4217 currency code, never a float

## Features

- **Home** — your net position in your default currency, one row per person with a
  balance, a settle-up suggestion per row, and settled friends behind a link.
- **Groups** — create a group, then its expense list, balances and totals, and
  settings: name, kind, default currency, default split, members, the invite link
  through the share sheet, archive and delete.
- **Expenses** — add and edit with any of the six split methods, multiple payers,
  itemized lines, notes, a receipt photo or PDF, comments and history, and delete
  with undo. Search filters by group, person, category, kind (expenses, payments,
  conversions) and dates.
- **Currency** — converted totals (`≈ CA$12.34` with the rates date) on balances,
  friends and groups, and an approximate converted amount on expenses in another
  currency. Preview, confirm and undo a conversion of a group's balances or a
  friend's direct balance to one currency; the recorded conversion shows in the
  expense list and in activity, and opens its own detail with undo and restore.
- **People** — friends with their balances, why a balance exists, settle up with a
  suggestion or a manual payment, reminders, add and remove friends, and joining a
  group from an invite link or token.
- **Activity** — the feed grouped by day with unread state and count, mark read or
  mark all read, and a tap opens the expense, group or person behind the entry.
- **First run** — an introduction of three pages, then the name and default currency with the
  phone's currency already chosen, then a first group, a first friend, or a look around. The phone's
  back button walks the pager back and leaves the app from its first page. Leaving the flow records
  the completion on the device and sends it in the background, and a call that did not get through
  is sent again at the next start. Settings keeps **Show introduction** to play the introduction
  again.
- **Settings** — profile (name and default currency), recurring schedules,
  Splitwise CSV import with a person mapping step, CSV export through the share
  sheet, agent connections (create, rename and revoke API keys) with MCP snippets,
  the server address, changing the server, signing out, and deleting your account:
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
- **Leaving a half-finished flow without the server** — the app keeps the completion in SecureStore
  under the person's id and sends it at the next start; web lets that person into `/app` through an
  HttpOnly cookie and retries the call at the next page load. The two stores are the clients' own,
  so neither form is shared.
- **Theme switch** — web only. The app follows the system light or dark setting.
- **Group charts** — web only. The app shows a category list, because it has no chart
  library.
- **Agent claim page** — web only. An agent's sign-in link opens in a browser.
- **Receipt camera and share sheet** — mobile only. The web app uploads files and copies links.
- **Server choice** — mobile only. The web app is served by its own ChipIn server, so it has no
  address to choose and always talks to the one that served it. The app's connect screen, the
  `/v1/server` check and the default server per build have no web counterpart.
- **Public deletion request page** — web only. The store listing links to a URL
  (`https://getchipin.app/delete-account`), and a page that deletes an account needs the session
  the app itself holds. The app has the delete flow natively under Settings.
- **iOS end-to-end runs** — a native Release build on macOS 26 with Xcode 26.4.1, the
  toolchain Expo builds SDK 58 with. Xcode 26 rejects `expo-modules-jsi`'s Swift 6
  code ("sending 'slot' risks causing data races"), so `patches/` carries Expo's own
  fix for it; Expo Go is not used, so the suite exercises the same bundle users get.

## Requirements

- Node 22 and pnpm 10
- The Android emulator from Android Studio, or a phone with Expo Go
- A running ChipIn server. During development the web dev server is the origin:
  it proxies `/v1/*` to the API and serves the `/auth/mobile/*` sign-in routes.

Install dependencies from the repository root:

```bash
pnpm install
```

## Run on the Android emulator

1. Start the emulator (the `Pixel_API_36` AVD is already set up on this machine).
2. Start the web dev server with the local auth bypass:

   ```bash
   LOCAL_AUTH_BYPASS=true pnpm dev:web
   ```

3. Start the API in another terminal:

   ```bash
   LOCAL_AUTH_BYPASS=true pnpm dev:api
   ```

4. Start the app. Expo Go is installed on the emulator automatically:

   ```bash
   pnpm --filter mobile android
   ```

   `pnpm dev:mobile` starts Metro without opening a device; press `a` there to
   open Android.

5. On the connect screen enter the web dev server as seen from the emulator:

   ```
   http://10.0.2.2:5173
   ```

   `10.0.2.2` is the emulator's name for the host loopback. If the web server
   listens on another port, use that port.

The server must run with `LOCAL_AUTH_BYPASS=true` for the emulator flow: the
discovery route then answers `local-bypass`, and the app takes the session from
an anonymous `/v1/me` response. No Google credentials are needed.

## Run on an iPhone with Expo Go

1. Install Expo Go from the App Store on the phone.
2. Run `pnpm dev:mobile` and scan the QR code with the Camera app. The phone and
   the computer must be on the same network.
3. Enter a server address the phone can reach. `localhost` points at the phone,
   not at the computer: use the computer's LAN address, for example
   `http://192.168.1.20:5173`. The web dev server binds to localhost by default;
   start it with `pnpm --filter web exec react-router dev --host 0.0.0.0` to
   accept LAN connections, or use a server that is already reachable.

Expo Go brings its own manifest and accepts plain http, and so does a
development build. A preview or production build accepts it only where the
section below allows it.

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

`app.config.ts` reads one input, `APP_VARIANT`, which `eas.json` sets per
profile, and writes `extra.buildKind`, `extra.defaultServerUrl`, the iOS ATS
settings and the Android cleartext settings from it. A build is a release build
when the kind is `preview` or `production`.

| Profile | `APP_VARIANT` | Default server | Plain http |
| --- | --- | --- | --- |
| `development` | `development` | none (empty address field) | anywhere |
| `preview` | `preview` | `https://getchipin.app` | only on this device |
| `production` | `production` | `https://getchipin.app` | only on this device |

`EXPO_PUBLIC_DEFAULT_SERVER_URL` overrides the default server for any profile,
which is how a release build gets pointed at the e2e stack; an empty value means
no default. A release build with no override ships `https://getchipin.app`.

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
  (`chipin://join/<token>`) is kept: the start URL carries it as
  `invite=<token>` so the server's sign-up rule accepts the new account, and
  the app opens the join screen once the session exists. A handoff that comes
  back with `error=signup_closed` shows the invite-only message on this screen.

Any 401 from the API deletes the token and returns to sign-in while keeping the
server address.

## Scripts

| Command | What it does |
| --- | --- |
| `pnpm --filter mobile start` | Metro and the Expo dev server |
| `pnpm --filter mobile android` | Start and open on an Android device or emulator |
| `pnpm --filter mobile ios` | Start and open on an iOS simulator (macOS only) |
| `pnpm --filter mobile api:generate` | Regenerate the Orval client from the OpenAPI file |
| `pnpm --filter mobile typecheck` | `tsc --noEmit` |
| `pnpm --filter mobile lint` | Typecheck and Biome |
| `pnpm --filter mobile test` | Vitest for the server check, the address rules, money parsing and the rest of `src/lib` |

## EAS builds

`eas.json` has three profiles. Each sets `APP_VARIANT`, which is the one
input `app.config.ts` reads for the network policy and the default server:

| Profile | Output | Default server | Network policy |
| --- | --- | --- | --- |
| `development` | Internal APK for development devices | none | plain http anywhere |
| `preview` | Internal APK for testing a release build | `https://getchipin.app` | https, plus plain http on this device |
| `production` | Android App Bundle with automatic version increment | `https://getchipin.app` | https, plus plain http on this device |

This machine is Linux, so iOS builds run on EAS too:

```bash
npx eas-cli build --profile preview --platform android
npx eas-cli build --profile preview --platform ios
```

The first build asks to log in and to link an Expo project. The repository does
not run EAS builds or store Expo credentials.

## API client

`pnpm --filter mobile api:generate` runs Orval with
`mobile/orval.config.ts` and writes `src/generated/api/`. The custom fetch in
`src/api/mutator.ts` adds the origin and bearer token from the session store,
renews a local-bypass session from an `Authorization` response header, and
clears the session on a 401. Do not edit the generated files.

## Layout

```
src/app/                 Expo Router screens (connect, tabs, group, expense, settings)
src/api/                 custom fetch, query client, API errors
src/components/          shared UI: text, money, buttons, fields, avatars, lists
src/generated/api/       Orval client and models (generated)
src/lib/                 money, server URL, dates, people, activity copy
src/session/             SecureStore state, discovery, PKCE, sign-in actions
src/theme/               receipt-paper palette and typography
```

## Checks

```bash
pnpm --filter mobile lint
pnpm --filter mobile test
cd mobile && npx expo export --platform android
```

The last command builds the JavaScript bundle without a device or an EAS build.
