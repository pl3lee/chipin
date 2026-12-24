# Store privacy answers

The answers App Store Connect and the Google Play Console need before ChipIn can be listed:
Apple's **App Privacy** questionnaire and Google Play's **Data safety** form. Every answer below
was read out of this repository on 2026-12-12 and names where it comes from. They must match the
public policy at `/privacy` ([web/app/features/legal/privacy-policy.tsx](../web/app/features/legal/privacy-policy.tsx));
change both in the same pull request.

Two answers are the same for every row:

- **Used for tracking: no.** The web app uses `posthog-js` and `posthog-node`, and the mobile app
  uses `posthog-react-native` (`web/package.json`, `mobile/package.json`), but only for error
  tracking, the expanded product events in `docs/SPEC.md`, operational diagnostics sent as
  structured logs, and masked session replay only in the web app or a verified mobile build
  when a person turns it on under **Share masked session replays** in Settings. There is no advertising identifier, no cross-app
  or cross-site tracking and no autocapture. Nothing is shared with a data broker. The
  destination is chosen by the connected server's operator. The hosted service at
  `getchipin.app` uses PostHog hosted in the United States. A self-hosted server operator
  chooses one provider for events and errors, either a PostHog-compatible destination or an
  OTLP collector, or turns them off, and structured logs follow a separate switch with their
  own collector. A fresh install sends nothing until its operator configures one, with no
  fallback to the official PostHog project.
- **Not sold.**

## What the code writes down

| Data | Where it lives | Retention |
| --- | --- | --- |
| Name, email, avatar URL, default currency, when they finished the introduction | `users`, including `onboarded_at` (`api/migrations/00001_init.sql:7`, `00007_onboarding.sql`) | Until the account is deleted |
| Profile photo (JPEG or PNG, re-encoded to strip metadata, 5 MiB and 16 megapixels cap) | Files under `UPLOAD_DIR/avatars` (`api/internal/gateway/avatarstore/impl.go:19`; `UPLOAD_DIR` in `api/internal/config/config.go:216`), with the current photo's opaque `/v1/avatars/{id}` URL on `users.avatar_url` | Until replaced or removed, or until the account is deleted. A replacement, removal or account deletion deletes the previous local file (`api/internal/service/avatar/impl.go`, `api/internal/service/account/impl.go`); an external provider URL stays with that provider until replaced or removed. A failed file removal on a replace or an account deletion is not retried |
| Sign-in identity: provider (Google, Apple), the provider's subject, client id, the address the provider returned, whether it is verified, whether it is the authoritative address for linking a placeholder, whether it is an Apple private relay address, and a Sign in with Apple refresh token | `sign_in_identities` (`api/migrations/00004_sign_in_identities.sql:33`, review added in `00006_review_sign_in_provider.sql`) | Until the account is deleted |
| Apple refresh tokens waiting for revocation | `apple_token_revocations` (`api/migrations/00005_apple_token_revocations.sql`) | Written when an account with Sign in with Apple is deleted; deleted once Apple accepts the revocation, and given up after 7 days (`api/internal/service/account/interface.go:47`) |
| Friendships: which two people know each other, through a shared group, a direct expense or an added person, and when it started (`created_at`) | `friendships` (`00001_init.sql:67`; written by `AddGroupFriendships`, `CreateExpenseFriendship`, `AddFriend` and `CopyPlaceholderFriendships` in `api/internal/repository/db/queries`) | Until one of them removes the friend; kept when an account is deleted |
| Group names and kinds, membership, default split weights | `groups`, `group_members` (`00001_init.sql:76`, `:94`) | Until the group is deleted. A group with no other signed-in person goes with the account |
| Placeholder names and emails | `users` rows with `created_by_user_id` set (`00001_init.sql:14`) | Until claimed; deleting the account that added one does not remove it |
| Expenses and payments: description, amounts, currency, date, category, split inputs, itemized lines, notes | `expenses`, `expense_payers`, `expense_shares`, `expense_items`, `expense_item_assignees` (`00001_init.sql:107-172`) | Deleting one sets `deleted_at` and keeps the row; the rows go with their group, and a direct expense, which has none, stays. A group that other members share stays when an account is deleted |
| Receipt files (JPEG, PNG, WebP, HEIC, PDF; 10 MB cap) | Files under `UPLOAD_DIR` (`api/internal/gateway/receiptstore/impl.go:19`, `:100`; `api/internal/config/config.go:140`); path on `expenses.receipt_path` | Until the file is replaced or removed from the expense (`SetReceipt`, `DeleteReceipt`); a deleted expense refuses both. Deleting an expense keeps the file, and deleting a group removes the rows and leaves the file with nothing pointing at it (`GroupServiceImpl.DeleteGroup`). Deleting an account removes the files of every expense, deleted ones included, in the groups that go with it (`ListReceiptPathsForGroups` has no `deleted_at` filter); it cannot find a file whose group was deleted earlier. Files on shared groups and direct expenses stay. A failed file removal on a replace or an account deletion is not retried |
| Comments and per-expense history | `expense_comments` (`00001_init.sql:174`), `activities` (`:202`) | Deleting a comment sets `deleted_at` and keeps the row; the rows go with their group, stay on a direct expense, and stay under "Deleted user" in a shared one |
| Currency conversions and the rates they used | `currency_conversions` (`api/migrations/00002_currency_conversions.sql:7`) | Undoing one sets `deleted_at` and keeps the row |
| Activity feed and read state | `activities`, `activity_recipients` (`00001_init.sql:202`, `:215`) | Read state until the account is deleted; the feed entries stay with the group |
| Recurring schedules | `recurring_schedules` (`00001_init.sql:186`) | Until stopped, or until the account that created it is deleted |
| Agent connections: the client id and name, the scopes the person approved, when it was approved and when it was last used | `oauth_grants` (`00009_oauth.sql`; written in `api/internal/service/oauth/impl.go`) | Until the person disconnects the agent or deletes the account; a disconnected grant keeps its row with `revoked_at` |
| Agent tokens: hashed access and refresh tokens, the grant they belong to, expiry, and when a refresh token was rotated or revoked | `oauth_access_tokens`, `oauth_refresh_tokens` (`00009_oauth.sql`) | Expiry, or at once when the grant is revoked; a rotated refresh token keeps its hashed row until the grant goes |
| OAuth clients the server registered, and cached client metadata documents (name, redirect URIs, website and logo URLs) | `oauth_clients` (`00009_oauth.sql`) | A dynamic registration stays until the database is reset: it records the app, not a person, and the person's connection is what goes with the account |
| Pending consent and device requests: client id, requested scopes, redirect URI, hashed codes, the polling interval the client must honour | `oauth_authorization_requests`, `oauth_authorization_codes`, `oauth_device_authorizations` (`00009_oauth.sql`) | Ten minutes at most; a decided or exchanged row is marked used and its codes stop working |
| Sessions: hashed session token and expiry | Redis key `session:<token hash>` (`api/internal/repository/session/impl.go`) | Expiry or sign-out |
| Push notifications: the Expo push token of each phone that turned them on, its platform (iOS or Android), and which kinds the person kept on | `push_devices` and the three `push_*` columns on `users` (`api/migrations/00012_push_notifications.sql`) | Until the app removes the token at Sign out or Delete account, until the account is deleted, or until Expo refuses it as no longer registered |
| Reports: reporter, what was reported, the reported person, reason, the reporter's details, a snapshot of the reported text, when it was resolved | `content_reports`; when the operator sets `REPORT_WEBHOOK_URL`, a summary is also posted to that URL | Kept for the operator's records; not deleted with either account |
| Blocks: who blocked whom, and when | `blocks` | Until unblocked, or until the blocker's account is deleted |
| Server logs covering the method, templated route, status, duration and request ID for API requests apart from health checks and telemetry relay calls | `api/internal/transport/httpapi/logging.go` | Log rotation of the host |
| Telemetry reports sent off the server when the operator has turned them on covering the internal person ID, fixed product and diagnostic event names, platform, service, environment, release, request ID, request method, route template, status, duration, severity, a stable error kind and cleaned stack frames | Sent to the destination the connected server's operator chose, through `POST /v1/telemetry` for client diagnostics and the product analytics and error paths in `docs/SPEC.md` | Kept by that destination for as long as its settings keep them. Ordinary successful traffic is sampled, while slow requests of at least one second, failures and worker warnings are retained in structured logs |

## Apple App Privacy

Answer "yes, we collect" only for these; everything else in the questionnaire is "no".

| Apple data type | Collected | Linked to identity | Used for tracking | Purposes |
| --- | --- | --- | --- | --- |
| Contact Info → Name | Yes | Yes | No | App Functionality |
| Contact Info → Email Address | Yes | Yes | No | App Functionality, Account Management |
| Contact Info → Other User Contact Info (a placeholder's name and email, added by someone else) | Yes | Yes | No | App Functionality |
| User Content → Photos or Videos (receipt images and profile photos) | Yes | Yes | No | App Functionality |
| User Content → Other User Content (expenses, payments, notes, comments, PDF receipts, imported CSV, reports and their details) | Yes | Yes | No | App Functionality |
| Identifiers → User ID (account ID, the Google or Apple subject in `sign_in_identities`, the client and connection ids of an approved agent) | Yes | Yes | No | App Functionality |
| Usage Data → Product Interaction (the API request log, the expanded product events for signing in, groups, invites, expenses, payments, settle-up starts, receipt uploads, finishing the introduction and those failures, operational diagnostics sent as structured logs, and a masked recording of an eligible screen only when the person turns on Share masked session replays in Settings in the web app or a verified mobile build) | Yes | Yes | No | App Functionality, Analytics, Security |
| Diagnostics → Crash Data (a server error, a failed page load, an unhandled error or promise rejection in the app, as a cleaned up exception sent to PostHog for the hosted service or to the operator chosen destination for a self-hosted server) | Yes | Yes | No | App Functionality, Analytics |
| Diagnostics → Other Diagnostic Data (IP address, client and user-agent strings, timings, status codes; the platform, app version, operating system and device type, service, environment and release in a telemetry report) | Yes | Yes | No | App Functionality, Analytics, Security (rate limits and abuse) |

Everything else is **not collected**: Health & Fitness, Financial Info (no card, bank account or
purchase is ever asked for — `docs/UX.md` and `docs/SPEC.md` have no payment integration, and
ChipIn moves no money), Location, Sensitive Info, Contacts (the phone's address book is never
read), Browsing History, Search History (in-app search is a filter over the ledger and is not
stored), Purchases, Device ID, Advertising Data, Performance Data.

Notes for the reviewer:

- Sign in with Apple and Google are the same row of `sign_in_identities`: a provider and the
  subject it issued, used only for authentication. One person can hold both. The address the
  provider returns is kept there as well, because it is what links a placeholder to the person who
  signs in with that address; an Apple private relay address is stored as it arrives, flagged, and
  the client id says which app the token belongs to.
- The Apple refresh token is a credential, not a data type: it is what lets the server ask Apple to
  revoke the sign-in once the account is deleted, and it is never sent to either client.
- A push token is not a Device ID and not a tracking identifier: Expo issues it for one install of
  ChipIn on one phone, no other app or server knows it, and nothing is derived from it. No Apple
  data type is newly collected, so this questionnaire stays as listed; the token is used for App
  Functionality, and the notification text it addresses (names, expense descriptions, amounts,
  comment text) reaches Apple only through Expo's push service, for a phone whose person turned
  notifications on.
- Telemetry follows the connected server, not a key shipped in the app. The hosted service at
  `getchipin.app` sends the reports below to PostHog hosted in the United States. An independent
  self-hosted server sends them only to the destination its operator configured. Its operator
  chooses one provider for events and errors, either a PostHog-compatible endpoint or an OTLP
  collector, or turns them off, and operational structured logs follow a separate switch with
  their own collector. A fresh install sends nothing until its operator
  configures a destination, there is no fallback to the official PostHog project, and the app
  sends nothing for these reports when discovery fails or the settings are missing. Reports carry
  the internal person ID, fixed event and error names, platform, service, environment, release,
  request ID, request method, route template, status, duration, severity, a stable error kind
  and cleaned stack frames, and do not carry names, email addresses, amounts, currencies, notes,
  receipts, free text, link addresses, query strings, dynamic path parts, bodies, credentials or
  images. Masked session replay is off by default. It appears in Settings as
  **Share masked session replays** in the web app only when the connected PostHog server
  advertises a non-zero replay rate, which controls web replay independently. Standard mobile
  builds keep the recorder and its switch off. Only a verified mobile build may show the
  switch, and only with EXPO_PUBLIC_CHIPIN_VERIFIED_NATIVE_REPLAY=true after native collector
  verification, when the server advertises a non-zero replay rate and the person opts in.
  Turning it on is scoped to that server, that account and that device, a session
  is sampled at most once and never above the server rate, and recording stops on turning it
  off, sign-out, a server change or a sensitive screen. Sign-in, invite and claim, receipt and
  expense editor screens are not recorded, text, inputs and images are masked on eligible
  screens, network details, console output, third-party plugins and automatic interaction
  tracking are turned off for replay, and replay does not start where masking or isolation
  cannot be verified. Before any rollout turns a replay rate on, the account holder should
  confirm how the current store guidance categorises a masked opt-in recording.
- The API does not store an IP address: the OAuth server keeps no client IP for a registration,
  a device request or a connection, and the HTTP request log does not record it
  (`api/internal/transport/httpapi/logging.go`).

## Google Play Data safety

### Data types

| Play data type | Collected | Shared | Processed ephemerally | Required or optional | Purposes |
| --- | --- | --- | --- | --- | --- |
| Personal info → Name | Yes | No | No | Required (account) | App functionality, Account management |
| Personal info → Email address | Yes | No | No | Required (account) | App functionality, Account management |
| Personal info → User IDs (account ID, the Google or Apple subject in `sign_in_identities`, the client and connection ids of an approved agent) | Yes | No | No | Required (account) | App functionality, Account management |
| Messages → Other in-app messages (comments on expenses) | Yes | No | No | Optional | App functionality |
| Photos and videos → Photos (receipt images and profile photos) | Yes | No | No | Optional | App functionality |
| Files and docs (PDF receipts, imported CSV) | Yes | No | No | Optional | App functionality |
| App activity → App interactions (the API request log, the expanded product events for signing in, groups, invites, expenses, payments, settle-up starts, receipt uploads, finishing the introduction and those failures, operational diagnostics sent as structured logs, and a masked recording of an eligible screen only when the person turns on Share masked session replays in Settings in the web app or a verified mobile build) | Yes | No | No | Required | App functionality, Analytics, Fraud prevention and security |
| App activity → Other user-generated content (expenses, payments, notes, group names) | Yes | No | No | Required | App functionality |
| App info and performance → Crash logs (a server error, a failed page load, an unhandled error or promise rejection in the app, as a cleaned up exception sent to PostHog for the hosted service or to the operator chosen destination for a self-hosted server) | Yes | No | No | Required | App functionality, Analytics |
| App info and performance → Diagnostics (the platform, app version, operating system and device type, service, environment and release in a telemetry report) | Yes | No | No | Required | App functionality, Analytics |
| Device or other IDs → Device or other IDs (the pseudonymous ChipIn user ID a telemetry report is linked to) | Yes | No | No | Required | App functionality, Analytics |

Everything else is **not collected**: Financial info, Health and fitness, Location, Contacts,
Calendar, Web browsing, Advertising ID (no advertising identifier), Audio files, SMS.

No Play data type is newly collected. The "Device or other IDs" row also covers the Expo push
token of a phone that turned notifications on: Expo issues it for one install of the app, the app
sends it to the ChipIn server, and the server posts notification text (names, expense descriptions,
amounts, comment text) through Expo's push service, which hands it to Apple or Google for delivery.
It is not an advertising identifier and is not used for tracking.

The "App interactions" row exists because the API logs requests as part of running the service
apart from health checks and telemetry relay calls (`api/internal/transport/httpapi/logging.go`). The "Crash logs", "Diagnostics" and "Device or other
IDs" rows are the telemetry reports ChipIn sends to the destination chosen by the connected
server's operator. They cover the expanded product events in `docs/SPEC.md` for signing in,
groups, invites, expenses, payments, settle-up starts, receipt uploads, finishing the
introduction and those failures, operational diagnostics sent as structured logs, and cleaned
error and crash reports, named by the internal user ID and carrying platform and app details
with no name, email address, amount, currency, note, receipt or free text. For the hosted
service that destination is PostHog in the United States, a service provider that processes
them for us and is not used for advertising or profiling here. An independent self-hosted
server operator chooses one provider for events and errors, either a PostHog-compatible
destination or an OTLP collector, or turns them off, structured logs follow a separate switch,
and a fresh install sends nothing until its operator configures one. Masked session replay
is off by default behind **Share masked session replays** in Settings in the web app and in a
verified mobile build only, with standard mobile builds keeping replay and its switch off, and
is described in the reviewer note above.

### Form answers

| Question | Answer |
| --- | --- |
| Does your app collect or share any of the required user data types? | Yes |
| Is any collected data shared with third parties? | No. Google and Apple only authenticate the sign-in and deliver a push notification to the phone it was addressed to; Expo's push service relays that notification text to Apple or Google; the exchange-rate services receive currency codes and nothing else (`api/internal/config/config.go:141`, `:92`); for the hosted service PostHog (United States) processes the analytics, crash and structured log reports described above, while a self-hosted server sends them only to the destination its operator configured and a fresh install sends nothing until one is configured; DigitalOcean and Cloudflare process the hosted data for us. None of them is allowed to use it for themselves. |
| Is all collected data encrypted in transit? | Yes. The site is HTTPS-only: `getchipin.app` is a `.app` domain, which is on the HSTS preload list; Cloudflare terminates TLS, Caddy serves the origin (`deploy/Caddyfile`), and the session cookie is `Secure` in production (`web/app/lib/env.server.ts:35`, `deploy/.env.web.example:10`). |
| Do you provide a way for users to request that their data be deleted? | Yes, in the app (Settings → Delete account) and on the web at https://getchipin.app/delete-account |
| Deletion request URL for the Play listing | `https://getchipin.app/delete-account` |
| Does the app create accounts? | Yes, through Google or Apple sign-in, and ordinary accounts have no password. The App Review account signs in through email with a fixed six-digit code supplied in App Store Connect; no mailbox is needed. |
| Is a copy of the data available? | Yes, CSV export in Settings → Import & export. |
| Data retention after deletion | Personal details are erased, sessions, agent connections and their tokens are revoked, an Apple refresh token is sent to Apple for revocation and dropped once Apple accepts it (or after 7 days), shared records stay under "Deleted user" so other members' balances keep adding up (issue #25), and backups age out within 30 days. |
| Children | Not directed at children under 13. |

## Where each answer comes from

- Data written by the API: `api/migrations/00001_init.sql`, `00002_currency_conversions.sql`,
  `00004_sign_in_identities.sql` and `00007_onboarding.sql`, and the services that fill them.
- Receipts and their file types: `api/internal/gateway/receiptstore/impl.go`,
  `UPLOAD_DIR` in `api/internal/config/config.go:140`.
- Profile photos, their format and re-encoding, and deletion: `api/internal/domain/avatar/models.go`,
  `api/internal/gateway/avatarstore/impl.go`, `api/internal/service/avatar/impl.go` and
  `api/internal/service/account/impl.go`; files sit under `UPLOAD_DIR/avatars`
  (`UPLOAD_DIR` in `api/internal/config/config.go:216`).
- Sessions in Redis: `api/internal/repository/session/impl.go`.
- Push tokens, their platform and the three preferences: `api/migrations/00012_push_notifications.sql`
  and `api/internal/repository/push/impl.go`; the dispatcher in `api/internal/service/push` posts
  through `api/internal/gateway/expopush` to `EXPO_PUSH_URL` (`api/internal/config/config.go:177`).
- Request logging in `api/internal/transport/httpapi/logging.go` records the method, templated route,
  status, duration and request ID and skips health checks and telemetry relay calls. It
  records no raw addresses or bodies.
- Agent connections, tokens and pending requests: `api/internal/service/oauth/impl.go`,
  `api/internal/repository/oauth/impl.go`, `api/migrations/00009_oauth.sql`.
- Exchange-rate providers: `FX_BASE_URL` and `FX_FALLBACK_BASE_URL` in
  `api/internal/config/config.go:141`, `:92`.
- Telemetry destinations, gates and signals: `docs/TELEMETRY.md` is the contract and
  `docs/SPEC.md` lists every product event and property. The resolved switches live in
  `api/internal/config/config.go` and are announced by the `telemetry` object in
  `GET /v1/server`, mirrored by mobile discovery. The legacy `analytics` object is advertised
  only when both events and errors use PostHog. PostHog error tracking and product analytics
  remain the only analytics SDKs in `web/package.json` and `mobile/package.json`, through
  `api/internal/gateway/posthog`, `api/internal/domain/analytics`,
  `web/app/lib/analytics-browser.ts`, `web/app/lib/analytics.server.ts`,
  `web/app/entry.server.tsx` (`handleError`) and `mobile/src/telemetry/telemetry.tsx`.
- No advertising SDK and no autocapture, and session replay off by default: masked replay is
  offered only when the connected PostHog server advertises a non-zero replay rate, under
  **Share masked session replays** in Settings, with consent scoped to that server, that
  account and that device. Standard mobile builds keep the recorder and its switch off, and
  only a verified mobile build with EXPO_PUBLIC_CHIPIN_VERIFIED_NATIVE_REPLAY=true after native
  collector verification may offer it when the server advertises a non-zero replay rate and the
  person opts in. The server rate controls web replay independently. A changed PostHog
  destination needs fresh consent for the new
destination before recording resumes. Eligible signed-in screens have text, inputs and images masked,
  network payloads, console capture, third-party plugins and automatic interaction analytics
  are off for replay, and sign-in, invite and claim, receipt and editor flows are excluded.
  Recording stops on opt-out, sign-out, a server change or a sensitive screen, is sampled
  once per session within the server rate, and fails closed where masking or isolation
  cannot be verified. Diagnostics carry no link addresses, query strings, dynamic path
  parts, bodies, credentials, names, financial data or images, so claim and invite tokens
  and search terms stay out of them.
- In-app links to the policy: `mobile/src/components/settings/about-section.tsx`,
  `mobile/src/lib/legal-links.ts`, `web/app/features/legal/legal-links.tsx`.
- Deletion: issue #25; the policy and the support page describe it as it will behave, and both
  already link to `/delete-account`.

## Keeping the answers in step

Re-read this file when a migration adds a table or column, when a dependency is added to either
client (an advertising SDK or cross-app tracking would change the "no tracking" answer), when
the deletion flow from issue #25 lands, when the database moves away from DigitalOcean Toronto
or the proxy away from Cloudflare, or when a connected server changes its telemetry provider,
turns structured log export on, advertises a non-zero replay rate, or a mobile build becomes
verified for replay.

The store listing text lives beside this file, in [`mobile/store/listing.md`](../mobile/store/listing.md),
and the age rating, content rights and export compliance facts in
[`mobile/store/questionnaire.md`](../mobile/store/questionnaire.md). The public policy and the store forms change in the same pull
request as the code.
