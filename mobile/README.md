# ChipIn mobile

## Platform differences

- Ship features on web and mobile together. Record the reason for each deliberate exception here and in the PR.
- Mobile has no landing page, so it needs a replayable introduction. It can use the phone locale for the initial currency, while web's server-rendered flow leaves that choice to the person.
- Keep Add expense floating on Home at standard text sizes and reserve a footer for it
  at larger system text sizes so it clears the balances. Keep the Add expense button
  in the group ledger.
  Native All expenses is a pushed search screen with an Add expense entry when the ledger
  is empty and a header share action for CSV. Narrow web puts Add expense beside Filters
  to keep the amount column clear.
- Open expense and conversion details as pushed screens and the expense editor as a
  dedicated screen. The native back stack keeps the source detail available after editing
  or duplicating. Pushed screens use platform navigation, while native sheets and editor
  pickers fade in reduced motion.
- Use the native date pickers for Filters so date entry follows the platform. Edit dates
  reopens the affected picker.
- Keep group debts and spending on Balances & totals so the group ledger has room for expenses.
  Confirm payments in the native Settle up modal and conversions in the native preview, where
  the old and resulting balances are visible. The shared conversion notice offers Undo
  and View conversion, which opens the pushed detail. The ledger keeps that detail reachable.
- Store the target currency of an unresolved conversion in mobile SecureStore, scoped to
  the server, signed-in person and affected group or direct balance. This keeps the ledger
  check available after an app restart. Web uses the tab's session storage across reloads.
- Ask for onboarding notification permission on mobile. Web has no push permission to request.
- Persist incomplete onboarding on each client using its own storage so a server outage does not block entry.
- Mobile follows the system theme. Web has a theme switch.
- Keep the category list on mobile, which has no chart library.
- Keep browser-agent consent on web. Mobile handles device approval in a sheet with a
  camera action for approval QR links and a code keyboard with autocorrect off.
- Offer invite paste on mobile for links copied from messages. Web invite links already open in the browser.
- For a failed pasted invite, let the person edit it. Send tapped dead links back to Groups.
- Offer app handoff on phone browsers, with continuing in the browser as the primary action.
  Mobile handles incoming invites in the app, including a confirmation before changing servers.
- Use the native camera, photo and file pickers for receipts. View PDF uses Expo's `File.preview`
  to open the selected file in Quick Look on iOS or an installed PDF viewer on Android, with
  a prompt to try a different file if the preview is unavailable. Offer Share receipt on expense
  detail and in the full-screen image viewer so the person can inspect and share in place.
  Use the share sheet for group invites and pass the group name where the chooser supports it.
  Copy remains available.
- Use full-row claim toggles, with an explicit Claim for action alongside long-press so both
  touch and assistive technology can reach the person picker.
- Leave server choice to mobile. Connect keeps the address and field feedback available for
  retry with the keyboard open. The web app already has a serving origin.
- Use pushed email address and code screens so Back can return to the retained address.
  Use the system keyboards and autofill for address and code entry.
- Keep push on mobile. Web already shows unread activity and would need a service worker
  and browser permission flow to deliver pushes. When Android permission is blocked, open
  app notification settings where supported and explain how to reach Notifications from
  App info on fallback. Keep category choices while permission is off.
- Publish a deletion request URL for the stores and keep signed-in account deletion in native Settings.
- Use native iOS tabs with SF Symbols and system glass. Android uses the JS tab navigator.
  Both label the tab and its landing screen Account and show the member's circular photo
  or a person icon on the tab. Settings destinations use the native stack for Back.
- Use native alerts for stopping a recurring expense and disconnecting a sign-in method
  or agent, where the confirmation names the target. Keep the CSV mapping summary,
  import action and errors in the sheet footer so they stay available through the preview.
- Give the native report sheet a visible Cancel action. Confirm before discarding a changed
  draft when Android Back or another dismissal gesture would close the sheet.
- Manage the focused comment composer inside the native ScrollView on mobile, using the
  native scroll offset and reported keyboard overlap to reveal it only when clipped. Web
  leaves the composer's visibility to the browser's own scroll-into-view and keyboard handling.

## Store listing

What App Store Connect and Google Play take is in [`store/`](store/README.md): the store text with
the count of every limited field, the age rating, content rights and export compliance facts,
and five Play screenshots. The iOS CI job captures [iPhone screenshots](store/screenshots-ios.md)
on a simulator. A physical iPhone is optional.
The data answers are [`../docs/store-privacy.md`](../docs/store-privacy.md).

The first release targets iPhone because iPad layouts have not been checked. Apple lets an app add iPad support later but never remove it.

## Requirements

Install [mise](https://mise.jdx.dev) and run `mise install`. Install Docker with Compose.

`mise install` does not put the tools on your PATH: activate mise in your shell
with `mise activate` (see the [mise docs](https://mise.jdx.dev/getting-started.html)) or prefix
commands with `mise exec --`, as in `mise exec -- pnpm dev:phone`.

Install dependencies from the repository root:

```bash
pnpm install
```

## Run on the Android emulator

1. Start an emulator from Android Studio's Device Manager.
2. Run `pnpm dev:phone --android`. Install the Android SDK through Android Studio
   and set `ANDROID_HOME` first.
3. On the connect screen enter `http://10.0.2.2:5173`, substituting the port set in `DEV_WEB_PORT` if needed.

To use Expo Go on the emulator, run `pnpm dev:phone` and press `a` in the Metro terminal.

## Test on your phone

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
the phone and the computer.

Use a trusted network. Anyone on the same network or tailnet can act as Dev User while local auth bypass is running. With both machines on one Tailscale tailnet, use:

```bash
DEV_HOST=$(tailscale ip -4) pnpm dev:phone
```

Give concurrent runs distinct API, web and Metro ports. Worktree names that differ only in punctuation, or past 63 bytes, can map to the same database. Set `DEV_DATABASE` to keep them apart. To reseed one worktree's database:

```bash
DATABASE_URL='postgres://chipin:chipin@localhost:54329/<db>?sslmode=disable' make -C api seed-reset
```

### Development builds

For standalone Metro, `pnpm --filter mobile start` targets the development client. Add `--go` for Expo Go.

A local iOS development build needs macOS and Xcode. A development build keeps working when the store's Expo Go moves to a newer SDK because it carries its own native code.

Maintainers make EAS development builds using access to the EAS project.

**iOS without a Mac.** A contributor without a Mac tests iOS in Expo Go on an iPhone, which covers
the screens, the data and most flows. A local iOS development build needs Xcode. An EAS cloud build
of the `development` profile needs a paid Apple Developer membership, your own EAS project
(`EAS_PROJECT_ID`, `EXPO_OWNER`) and a bundle identifier other than `app.chipin.mobile`.

For a native iOS check, ask a maintainer to run the [`e2e-mobile`](../.github/workflows/e2e-mobile.yml) workflow with `ios` set on your branch. Use the native Release build to exercise the same bundle users get.

### The second user

The second account appears as **App Review** and shares a seeded group with Dev User.
Sign in with **Continue with email** using the second-user address and code in the ready block.
The defaults are `friend@chipin.local` and `424242` (`DEV_FRIEND_CODE` overrides the code). Mailpit
runs with the dev stack at <http://localhost:18125>; its message API is available for ordinary
email sign-in tests. To switch users on the phone, sign out in Settings and use **Continue with email**.

### Stop the stack

Press Ctrl-C to stop the foreground run. A run in the background outlives its terminal, so stop it by
name:

```bash
pnpm dev:phone:down
```

### An isolated stack

Use [`e2e/up.sh`](../e2e/up.sh) for a parallel run or to try a branch without touching the dev stack. To point a phone at it:

```bash
REACT_NATIVE_PACKAGER_HOSTNAME=<host> pnpm --filter mobile exec expo start --lan --go --port 8082
```

`--port 8082` keeps this Metro off port 8081, which belongs to `pnpm dev:phone`, and `--go`
opens the app in Expo Go. On the connect screen enter `http://<host>:15173`, where `<host>` is the
computer's LAN or tailnet address. See [`e2e/lib.sh`](../e2e/lib.sh) for stack settings and the
[E2E README](../e2e/README.md) for suite instructions.

## Default server and HTTPS in release builds

Use HTTPS for store builds connecting to self-hosted LAN servers so sessions stay encrypted. Keep development HTTP available for emulators and LAN origins that are unknown at build time.

On Android, give your LAN server a TLS certificate to reach it from a store build.

## Sign-in

Persist the server origin and session token only in `expo-secure-store`. Keep both out of other stores and persisted caches.

Check the discovery service marker to distinguish ChipIn from captive portals or proxies that also return HTTP 200.

Use a registered sign-in route for the redirect so the app can finish sign-in on the existing screen. Keep Expo Go redirects development-only because another Expo Go app could receive the code.

## Release builds

Run the [mobile release workflow](../.github/workflows/mobile-release.yml) from the Actions tab for a manual release. Approve both environment jobs together when dispatching a release for both platforms.

```bash
git tag mobile-v0.1.0   # after bumping "version" in mobile/package.json
git push origin mobile-v0.1.0
```

EAS submission alone adds the internal TestFlight group.

An ad hoc IPA lists the testers' device IDs, and artifacts in a public repository are readable by anyone signed in to GitHub. To install a preview on a device, run a preview build by hand on EAS using the commands in [The EAS CLI](#the-eas-cli).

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

GitHub runs the workflow file from the tagged commit. Restrict tag creation
and require environment approval as described in step 4 below.

GitHub keeps one pending release. A third release replaces the waiting
second one. Cancelling Android does not stop its EAS build.

If the Android job times out, the build continues at
[expo.dev](https://expo.dev); read its page before restarting. The iOS job stops
its local build when the job stops. If the `ios` job stops before **Submit iOS**,
start again: the skipped build number does no harm, and App Store Connect accepts
gaps. If it stops during **Submit iOS**, check the submission on
[expo.dev](https://expo.dev) before starting again.

Local iOS builds are free for a public repository and do not count against the Expo build limit. EAS holds signing credentials for both platforms.

### Versions

Bump the marketing version in a normal pull request to `main`, then tag.

Remote build numbering starts at 1 for the first build.

### Where a build lands

- **iOS**: Release to App Store review in App Store Connect. Public testers install the TestFlight build only after Apple approves it for external testing.
- **Android**: Complete the rollout in the Play Console, including the first release while the app is a draft there.

Publish to the public App Store or Play production track in the respective console.

### No EAS Update, for now

Without EAS Update there is one delivery path, so every installed version is a
store build that went through review and no runtime version has to be managed.

### The EAS CLI

Run the workflow's pinned EAS CLI version by hand from `mobile/`. EAS takes the git repository around the app directory ([monorepos](https://docs.expo.dev/build-reference/build-with-monorepos/)). On Linux, a hand-run iOS build needs the EAS cloud. A build run by hand needs the project id and account:

```bash
export EAS_PROJECT_ID=<project id> EXPO_OWNER=<account>
npx eas-cli@27.11.0 build --profile preview --platform android
npx eas-cli@27.11.0 build --profile preview --platform ios
```

## Set up once

Keep credentials out of the repository. Do it in this order.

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
   EAS evaluates `app.config.ts` again on its builder, where the runner's environment does not exist ([FAQ](https://docs.expo.dev/eas/environment-variables/faq/), [usage](https://docs.expo.dev/eas/environment-variables/usage/#using-environment-variables-with-expo-build)).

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
    both). A non-interactive iOS submit needs the App Store Connect app ID
    ([submit iOS](https://docs.expo.dev/submit/ios/#use-other-cicd-services)).
    Update `submit.production.ios.ascAppId` when the identifier changes.

12. **The first Play release.** The Expo docs do not ask for a manual first
    upload: `eas submit` creates the app's first release on the internal testing
    track once the app exists in the Play Console
    ([first-time submission](https://docs.expo.dev/submit/android/#first-time-submission)).
    Google Play refuses a release that is not a draft while the app itself is
    still a draft ("Only releases with status draft may be created on draft
    app", [tracks](https://developers.google.com/android-publisher/tracks)), and
    the app stays a draft until the store listing, the content rating and the
    rest of the Play setup are done. Open the Play Console and complete the
    rollout. **After the first release has gone out**, change `releaseStatus` to
    `"completed"` in `mobile/eas.json` so later submits roll out on the internal
    track by themselves; leaving it out means the same thing, because EAS sends
    `completed` by default
    ([releaseStatus](https://docs.expo.dev/eas/json/#releasestatus)). The answers
    for Play's **Data safety** form and Apple's privacy questionnaire are in
    [`../docs/store-privacy.md`](../docs/store-privacy.md).

13. **Android certificate fingerprints.** When something does need a fingerprint, use the **App Signing** certificate's SHA-256 from Play Console → App integrity. Google Play re-signs the app.
14. **Export compliance.** `ITSAppUsesNonExemptEncryption: false` lets TestFlight review proceed without a **Missing Compliance** prompt ([TestFlight](https://docs.expo.dev/submit/testflight/)). Review the app and every linked library before changing the declaration.
15. **The external TestFlight group and Test Information.** In App Store Connect, create an external group named **Public testers**. Fill in **Test Information** with the beta app description, feedback email, Beta App Review contact, and review-account sign-in details.

To release from a tag, bump `version` in
`mobile/package.json` on `main`, then `git tag mobile-v<version>` and push it.

## Telemetry, diagnostics and crash reports

Before setting `EXPO_PUBLIC_CHIPIN_VERIFIED_NATIVE_REPLAY=true`, verify native masking, touch capture and screen transitions against a test collector on both platforms. Confirm Expo Go starts cleanly without the native recorder.

The PostHog recorder is process-wide and its owner only clears at SDK shutdown. Preserve isolation between server destinations when changing recorder lifecycle or updating the SDK.

Leave native crash collection off. Its persisted queues cannot be discarded synchronously on a server switch from JavaScript.

### Source map uploads (opt-in, operator-run)

Supply the following on the builder through EAS environment variables or a dotenv file named by `CHIPIN_POSTHOG_DOTENV_FILE` (a project-relative path):

- `HOG_PERSONAL_API_KEY`, `HOG_PROJECT_ID` and `HOG_HOST` (or the `POSTHOG_CLI_*`
  equivalents the CLI reads), pointing at the operator's own PostHog-compatible host.
- `posthog-cli` (0.16 or newer; `hog` is used when installed) on the builder's `PATH`,
  authenticated for that project. The release maps bind through the SDK's app version and
  namespace, so keep the build's version ahead of any earlier upload.

## API client

Keep the API mutator independent of session lifecycle to avoid an import cycle through the generated client.

## Push notifications

If permission is still unasked, ask once after the first successful group creation, group join or reminder. Never ask at launch.

Delivery belongs to the Expo project, not to this repository:

- **iOS:** upload the APNs key under `eas credentials` → iOS → Push Notifications.

- **Android:** For setup, point `android.googleServicesFile` at `google-services.json` in the build and configure the FCM V1 key on Expo. The field is currently unset. Android push setup is planned with the Android release. The app logs a warning and skips registration if token acquisition fails.

## Data freshness and pull to refresh

Gate screen-owned query subscriptions on route focus. Keep navigator layout and root bootstrap queries independent of screen focus.

Apply the refresh remount key to the scroll view itself. Remounting only the control can leave iOS content inset or leave the spinner animating after a quick tab switch.

## Sheets and native presentations

Use `BottomSheetModal` for custom bottom sheets. Keep native modal animation disabled so the backdrop does not slide with the panel.

Defer actions that open an alert, another modal, a share sheet or a modal route until dismissal completes. Use `useSheetAction()` for these actions because iOS drops a second presentation during dismissal.

Keep the device approval QR scanner inside its parent modal so React Native presents it from the nearest view controller.

## Layout

Keep tests outside `src/app/` because Expo Router bundles route files.

## Shared chrome

Reuse shared chrome for screen titles, header actions, section labels, list cards and text links. Write section labels in sentence case.

## Loading skeletons

Match the loaded region's section order, cards, dividers, spacing, avatars, icons and trailing amounts so the layout stays stable. Include loaded labels, headers and summaries. Use the same text variant and row dimensions, and share the list card.

Colocate a row or card's skeleton with the loaded component and share its layout constants. Show enough placeholder rows for the typical first viewport and clip the rest.

Keep the skeleton until every query its region needs has resolved, then replace it with the content.

## Checks

To check the Android JavaScript bundle without a device or EAS build:

```bash
cd mobile && npx expo export --platform android
```
