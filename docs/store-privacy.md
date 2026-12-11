# Store privacy answers

The answers App Store Connect and the Google Play Console need before ChipIn can be listed:
Apple's **App Privacy** questionnaire and Google Play's **Data safety** form. Every answer below
was read out of this repository on 2026-12-03 and names where it comes from. They must match the
public policy at `/privacy` ([web/app/features/legal/privacy-policy.tsx](../web/app/features/legal/privacy-policy.tsx));
change both in the same pull request.

Two answers are the same for every row:

- **Used for tracking: no.** The web app uses `posthog-js` and `posthog-node`, and the mobile app
  uses `posthog-react-native` (`web/package.json`, `mobile/package.json`), but only for error
  tracking and the four product events in [issue #51](https://github.com/pl3lee/chipin/issues/51):
  no advertising identifier, no cross-app or cross-site tracking, no session replay and no
  autocapture. Nothing is shared with a data broker.
- **Not sold.**

## What the code writes down

| Data | Where it lives | Retention |
| --- | --- | --- |
| Name, email, avatar URL, default currency, when they finished the introduction | `users`, including `onboarded_at` (`api/migrations/00001_init.sql:7`, `00007_onboarding.sql`) | Until the account is deleted |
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
| Pending consent and device requests: client id, requested scopes, redirect URI, hashed codes, the client's IP-derived polling interval | `oauth_authorization_requests`, `oauth_authorization_codes`, `oauth_device_authorizations` (`00009_oauth.sql`) | Ten minutes at most; a decided or exchanged row is marked used and its codes stop working |
| Sessions: hashed session token and expiry | Redis key `session:<token hash>` (`api/internal/repository/session/impl.go`) | Expiry or sign-out |
| Push notifications: the Expo push token of each phone that turned them on, its platform (iOS or Android), and which kinds the person kept on | `push_devices` and the three `push_*` columns on `users` (`api/migrations/00012_push_notifications.sql`) | Until the app removes the token at Sign out or Delete account, until the account is deleted, or until Expo refuses it as no longer registered |
| Server logs: method, path, status, duration, request and response bodies with secrets redacted and bodies cut at 16 KB | `api/internal/api/logging.go` | Log rotation of the host |

## Apple App Privacy

Answer "yes, we collect" only for these; everything else in the questionnaire is "no".

| Apple data type | Collected | Linked to identity | Used for tracking | Purposes |
| --- | --- | --- | --- | --- |
| Contact Info → Name | Yes | Yes | No | App Functionality |
| Contact Info → Email Address | Yes | Yes | No | App Functionality, Account Management |
| Contact Info → Other User Contact Info (a placeholder's name and email, added by someone else) | Yes | Yes | No | App Functionality |
| User Content → Photos or Videos (receipt images) | Yes | Yes | No | App Functionality |
| User Content → Other User Content (expenses, payments, notes, comments, PDF receipts, imported CSV) | Yes | Yes | No | App Functionality |
| Identifiers → User ID (account ID, the Google or Apple subject in `sign_in_identities`, the client and connection ids of an approved agent) | Yes | Yes | No | App Functionality |
| Usage Data → Product Interaction (the API request log, and the four PostHog events) | Yes | Yes | No | App Functionality, Analytics, Security |
| Diagnostics → Crash Data (a server error, a failed page load, an unhandled error or promise rejection in the app, as a PostHog exception) | Yes | Yes | No | App Functionality, Analytics |
| Diagnostics → Other Diagnostic Data (IP address, client and user-agent strings, timings, status codes; the app version, operating system and device type in a PostHog report) | Yes | Yes | No | App Functionality, Analytics, Security (rate limits and abuse) |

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
- The API does not store an IP address: the OAuth server keeps no client IP for a registration,
  a device request or a connection, and the HTTP request log does not record it
  (`api/internal/api/logging.go`).

## Google Play Data safety

### Data types

| Play data type | Collected | Shared | Processed ephemerally | Required or optional | Purposes |
| --- | --- | --- | --- | --- | --- |
| Personal info → Name | Yes | No | No | Required (account) | App functionality, Account management |
| Personal info → Email address | Yes | No | No | Required (account) | App functionality, Account management |
| Personal info → User IDs (account ID, the Google or Apple subject in `sign_in_identities`, the client and connection ids of an approved agent) | Yes | No | No | Required (account) | App functionality, Account management |
| Messages → Other in-app messages (comments on expenses) | Yes | No | No | Optional | App functionality |
| Photos and videos → Photos (receipt images) | Yes | No | No | Optional | App functionality |
| Files and docs (PDF receipts, imported CSV) | Yes | No | No | Optional | App functionality |
| App activity → App interactions (the API request log, and the four PostHog events) | Yes | No | No | Required | App functionality, Analytics, Fraud prevention and security |
| App activity → Other user-generated content (expenses, payments, notes, group names) | Yes | No | No | Required | App functionality |
| App info and performance → Crash logs (a server error, a failed page load, an unhandled error or promise rejection in the app, as a PostHog exception) | Yes | No | No | Required | App functionality, Analytics |
| App info and performance → Diagnostics (the app version, operating system and device type in a PostHog report) | Yes | No | No | Required | App functionality, Analytics |
| Device or other IDs → Device or other IDs (the pseudonymous ChipIn user ID a PostHog report is linked to) | Yes | No | No | Required | App functionality, Analytics |

Everything else is **not collected**: Financial info, Health and fitness, Location, Contacts,
Calendar, Web browsing, Advertising ID (no advertising identifier), Audio files, SMS.

No Play data type is newly collected. The "Device or other IDs" row also covers the Expo push
token of a phone that turned notifications on: Expo issues it for one install of the app, the app
sends it to the ChipIn server, and the server posts notification text (names, expense descriptions,
amounts, comment text) through Expo's push service, which hands it to Apple or Google for delivery.
It is not an advertising identifier and is not used for tracking.

The "App interactions" row exists because the API logs every request as part of running the
service (`api/internal/api/logging.go`). The "Crash logs", "Diagnostics" and "Device or other
IDs" rows are the PostHog reports ChipIn sends when the server it is connected to announces a
PostHog project: four product events and error/crash reports, named by the internal user ID, with
no name, email address, amount, currency, note, receipt or free text. PostHog is a service
provider that processes them for us; it is not used for advertising or profiling, and a
self-hosted server that sets no `POSTHOG_PROJECT_TOKEN` sends nothing.

### Form answers

| Question | Answer |
| --- | --- |
| Does your app collect or share any of the required user data types? | Yes |
| Is any collected data shared with third parties? | No. Google and Apple only authenticate the sign-in and deliver a push notification to the phone it was addressed to; Expo's push service relays that notification text to Apple or Google; the exchange-rate services receive currency codes and nothing else (`api/internal/config/config.go:141`, `:92`); PostHog (United States) processes the analytics and crash reports described above; DigitalOcean and Cloudflare process the data for us. None of them is allowed to use it for themselves. |
| Is all collected data encrypted in transit? | Yes. The site is HTTPS-only: `getchipin.app` is a `.app` domain, which is on the HSTS preload list; Cloudflare terminates TLS, Caddy serves the origin (`deploy/Caddyfile`), and the session cookie is `Secure` in production (`web/app/lib/env.server.ts:35`, `deploy/.env.web.example:10`). |
| Do you provide a way for users to request that their data be deleted? | Yes, in the app (Settings → Delete account) and on the web at https://getchipin.app/delete-account |
| Deletion request URL for the Play listing | `https://getchipin.app/delete-account` |
| Does the app create accounts? | Yes, through Google or Apple sign-in, and ordinary accounts have no password. The App Review account (#24) signs in with an email and a password on `/app-review`; a server without that account answers 404 there, so the page never advertises a way in that the API would refuse (`web/app/routes/app-review.tsx`, `mobile/src/app/review-sign-in.tsx`). |
| Is a copy of the data available? | Yes, CSV export in Settings → Import & export. |
| Data retention after deletion | Personal details are erased, sessions, agent connections and their tokens are revoked, an Apple refresh token is sent to Apple for revocation and dropped once Apple accepts it (or after 7 days), shared records stay under "Deleted user" so other members' balances keep adding up (issue #25), and backups age out within 30 days. |
| Children | Not directed at children under 13. |

## Where each answer comes from

- Data written by the API: `api/migrations/00001_init.sql`, `00002_currency_conversions.sql`,
  `00004_sign_in_identities.sql` and `00007_onboarding.sql`, and the services that fill them.
- Receipts and their file types: `api/internal/gateway/receiptstore/impl.go`,
  `UPLOAD_DIR` in `api/internal/config/config.go:140`.
- Sessions in Redis: `api/internal/repository/session/impl.go`.
- Push tokens, their platform and the three preferences: `api/migrations/00012_push_notifications.sql`
  and `api/internal/repository/push/impl.go`; the dispatcher in `api/internal/service/push` posts
  through `api/internal/gateway/expopush` to `EXPO_PUSH_URL` (`api/internal/config/config.go:177`).
- Request and response logging, with its redaction list: `api/internal/api/logging.go`.
- Agent connections, tokens and pending requests: `api/internal/service/oauth/impl.go`,
  `api/internal/repository/oauth/impl.go`, `api/migrations/00009_oauth.sql`.
- Exchange-rate providers: `FX_BASE_URL` and `FX_FALLBACK_BASE_URL` in
  `api/internal/config/config.go:141`, `:92`.
- PostHog error tracking and product analytics, the only analytics SDKs: `api/internal/gateway/posthog`,
  `api/internal/domain/analytics`, `web/app/lib/analytics-browser.ts`, `web/app/lib/analytics.server.ts`,
  `web/app/entry.server.tsx` (`handleError`), `mobile/src/analytics`; the switch is
  `POSTHOG_PROJECT_TOKEN` in `api/internal/config/config.go`, announced by `GET /v1/server` and
  `/auth/mobile/discovery`, and `docs/SPEC.md` lists every event and property.
- No advertising SDK, no session replay and no autocapture: `web/app/lib/analytics-browser.ts` sets
  `autocapture: false`, `capture_pageview: false`, `disable_session_recording: true` and
  `mask_all_text: true`, and its `before_send` deletes `$current_url`, `$referrer` and the other
  page-address properties, so claim and invite tokens and search terms never leave the browser;
  `mobile/src/analytics/client.ts` sets `enableSessionReplay: false`, `captureAppLifecycleEvents:
  false` and the RN provider's touch autocapture stays off.
- In-app links to the policy: `mobile/src/components/settings/about-section.tsx`,
  `mobile/src/lib/legal-links.ts`, `web/app/features/legal/legal-links.tsx`.
- Deletion: issue #25; the policy and the support page describe it as it will behave, and both
  already link to `/delete-account`.

## Keeping the answers in step

Re-read this file when a migration adds a table or column, when a dependency is added to either
client (an advertising SDK or cross-app tracking would change the "no tracking" answer), when
the deletion flow from issue #25 lands, or when the database moves away from DigitalOcean Toronto
or the proxy away from Cloudflare.

The store listing text lives beside this file, in [`mobile/store/listing.md`](../mobile/store/listing.md),
and the age rating, content rights and export compliance facts in
[`mobile/store/questionnaire.md`](../mobile/store/questionnaire.md). The public policy and the store forms change in the same pull
request as the code.
