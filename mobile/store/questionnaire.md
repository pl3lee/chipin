# Store questionnaire facts

Apple's age rating questionnaire, Play's content rating (IARC) form, and the questions App Store
Connect asks once per app: copyright, content rights, export compliance. Every line is a fact read
out of this repository, with the file it comes from. **The answer column is empty on purpose**: the
rating and the legal statements are the account holder's to make, not a repository's.

## Apple: age rating

Answers go into App Store Connect → App information → **Age rating**. Apple gives 4+, 9+, 13+, 16+
and 18+, plus content descriptors.

| Question the form asks | Fact and where it comes from | Answer |
| --- | --- | --- |
| Does the app contain user-generated content? | Yes. People who share a group write expense descriptions, notes, comments and group names, and attach receipt photos and PDFs: `expense_comments` and `expenses` in `api/migrations/00001_init.sql`, the editors in `mobile/src/components/expense-editor/` and `web/app/features/expense-editor/`. There is no public feed: a person only sees the groups and expenses they belong to (`api/internal/service/balance`, `api/internal/repository/expense`). | |
| …is that content moderated, filtered or reported? | No. There is no report button, no profanity filter and no moderator anywhere (`grep -rniE "\\breport\\b|moderat" mobile/src web/app` finds two comments and a link to the GitHub issue tracker). The people in a group are people who chose to share a ledger with each other: an invite link, an email, or a name someone typed. | |
| Does the app contain comments? | Yes, comments on an expense, with delete for their author (`expense_comments`, `api/internal/domain/expense/errors.go`). | |
| Does the app allow people to invite others? | Yes: an invite link through the share sheet (`mobile/src/components/groups`, `api/` invite token route) and a placeholder added by name; the invite link is what the other person opens (`/join/:token` in `web/app/routes.ts`). | |
| Does the app link out to the web? | Yes, three fixed pages: privacy, terms and support open in the in-app browser on the official site (`mobile/src/lib/legal-links.ts`, `expo-web-browser`). The support page links to a GitHub repository and a mailto address (`web/app/features/legal/support-page.tsx`). There is no browser field and no user-supplied URL. | |
| Unrestricted web access? | No. The web view opens three constants and nothing else (`mobile/src/lib/legal-links.ts`). | |
| Does the app contain advertising? | No advertising SDK, no ad slot, no sponsored content (`mobile/package.json`, `web/package.json`; `docs/store-privacy.md`). | |
| Does the app offer in-app purchases, subscriptions or loot boxes? | No. There is no purchase, subscription or paywall code in either client (`mobile/package.json`, `web/package.json`, `api/go.mod`). | |
| Violence, sexual content, nudity, horror, drugs, alcohol, gambling, medical or safety content? | Nothing in the app produces, displays or links to any of it. The only free text is what people type into an expense, a note, a comment or a group name, and the only pictures are receipts they attach. | |
| Gambling or contests? | No gambling, no contest, no game of chance. | |
| Can people talk to strangers? | No public discovery, no directory and no messaging: a person reaches another only through a group they were both added to or an invite one of them sent (`api/internal/service/group`). | |
| Does the app use the camera or the photo library? | The camera photographs a receipt; the photo library attaches an existing one. Both strings are set in `mobile/app.config.ts` (`cameraPermission`, `photosPermission`). | |
| Does the app track people? | No cross-app tracking: no advertising identifier and no attribution SDK. PostHog is present for error tracking, the expanded product events in `docs/SPEC.md`, structured logs and operational diagnostics, with no autocapture. Masked session replay is off by default and is offered in the web app or a verified mobile build only when the connected PostHog server advertises a non-zero replay rate, under **Share masked session replays** in Settings, and standard mobile builds keep replay and its switch off, with the choice scoped to that server, that account and that device and fresh consent for the new destination after a destination change, sampled within the server rate, with sensitive sign-in, invite and claim, receipt and editor screens not recorded (`mobile/src/telemetry/telemetry.tsx`, `web/app/lib/analytics-browser.ts`, `docs/SPEC.md`, `docs/TELEMETRY.md`). The destination follows the connected server's operator, with the hosted `getchipin.app` service using PostHog hosted in the United States and a self-hosted server operator choosing one provider for events and errors, either a PostHog-compatible destination or an OTLP collector, or turning them off, with structured logs on a separate switch. This is the same fact as Apple's App Privacy "Used for tracking: no". | |
| Made for kids? | The app is not directed at children: `web/app/features/legal/privacy-policy.tsx` says under 13, and the store listing is in the Finance category. | |

## Google Play: content rating (IARC) and app content

| Question the form asks | Fact and where it comes from | Answer |
| --- | --- | --- |
| Category and content rating questionnaire | The app shares a ledger between people who know each other; users can post text (descriptions, notes, comments) and images (receipts) that only their group sees. | |
| Does the app share user location? | No location permission is requested and no location API is used (`mobile/app.config.ts`, `mobile/package.json`). | |
| Does the app allow users to interact or exchange content? | Yes, within a group: comments, expenses, receipts (`expense_comments`, `receipts` via `api/internal/gateway/receiptstore`). | |
| Digital purchases? | None. | |
| Account deletion | In the app: Settings → Delete account (`mobile/src/app/settings`, delete screen) and on the web at https://getchipin.app/delete-account (`web/app/routes/delete-account.tsx`). | |
| Data safety | The answers are in [`../../docs/store-privacy.md`](../../docs/store-privacy.md), row by row. | |
| Permissions the manifest declares | Camera and photo library (receipts). Audio recording is **not** used: `expo-image-picker`'s plugin adds `RECORD_AUDIO` unless it is told otherwise, so `mobile/app.config.ts` passes `microphonePermission: false`. The release APK built in CI also carries the install-time permissions `INTERNET`, `ACCESS_NETWORK_STATE`, `VIBRATE`, `USE_BIOMETRIC` and `USE_FINGERPRINT`, the legacy storage permissions (up to SDK 32), and `SYSTEM_ALERT_WINDOW`. | |
| App access (review sign-in) | The review account and its credentials are issue #24; [listing.md](listing.md) says how a reviewer signs in without a Google account. | |
| Ads declaration | No ads. | |
| News app / COVID / financial features declarations | Not a news app. It is a ledger, and it does not move money (no payment provider in `api/go.mod`, `web/package.json` or `mobile/package.json`). | |

## Copyright line

App Store Connect requires "the name of the person or entity that owns the exclusive rights to the
app, preceded by the year the rights were obtained (for example, 2014 Example, Inc.)"
([App Store Connect, app information](https://developer.apple.com/help/app-store-connect/reference/app-information/)).

| Fact | Where it comes from | Answer |
| --- | --- | --- |
| The repository's licence names one holder and one year | `LICENSE`: "Copyright (c) 2026 Pak Lam (Billy) Lee" | |
| The app's bundle identifier and display name | `app.chipin.mobile`, "ChipIn" in `mobile/app.config.ts` | |

The year to write is the year the rights were obtained, which is the holder's call. Copy the
holder's name exactly as it should read on the store page, then write it as
`<year> <holder>`: Apple adds the © symbol itself.

## Content rights (Apple)

Apple asks whether the app contains, shows or accesses third-party content, and whether the
developer has the rights to it.

| Fact | Where it comes from | Answer |
| --- | --- | --- |
| Fonts | Bricolage Grotesque, Geist and Geist Mono, SIL Open Font License 1.1, through `@expo-google-fonts/bricolage-grotesque`, `@expo-google-fonts/geist` and `@expo-google-fonts/geist-mono`; each package's `license` field reads `MIT AND OFL-1.1`, and the licence text ships in its `LICENSE` | |
| Icons | Ionicons, MIT, through `@expo/vector-icons` (MIT, `mobile/package.json`); Lucide, ISC, through `lucide-react-native` (ISC) on the phone and `lucide-react` (ISC) on the web (`web/package.json`) | |
| Artwork | The receipt mark and both store images are this repository's own SVGs (`mobile/assets/src`, `mobile/store/src`) | |
| Photographs, logos, brand names of other products | None in the repository or the app | |
| Content people upload | Their own receipts; the app only stores them for the group that can already see the expense (`api/internal/gateway/receiptstore/impl.go`) | |

## Export compliance (Apple)

App Store Connect asks on every build whether the app uses encryption, and offers exemptions for
standard encryption.

| Fact | Where it comes from | Answer |
| --- | --- | --- |
| The app talks to its server over https. In release builds it also speaks plain http to a server on this device, and on iOS to a server on the local network by its `.local` name | `mobile/app.config.ts`: release builds set `NSAllowsArbitraryLoads: false` with `NSAllowsLocalNetworking: true`; Android sets `usesCleartextTraffic: false` and a network security config that allows `localhost`, `127.0.0.1` and `10.0.2.2` (`mobile/plugins/with-network-security-config.js`), so it refuses a `.local` host. The connect screen takes `http://` for those hosts and any `.local` name (`mobile/src/lib/server-url.ts`) | |
| The app implements no cipher of its own | `mobile/src` imports no cryptography beyond `expo-crypto`, which computes a SHA-256 hash for the OAuth PKCE challenge and stores nothing (`mobile/src/session/pkce.ts`) | |
| No key management in the app | The session token is kept in `expo-secure-store` (`mobile/src/session`), which is the platform keychain | |
| The question is left to a person | `mobile/README.md`, "Set up once" step 14: `ITSAppUsesNonExemptEncryption` is deliberately unset, because the answer is a legal statement about the app and every library it links | |
