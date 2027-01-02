# Mobile end-to-end suite

```bash
e2e/up.sh                     # API on 18080, web on 15173, fake FX on 18090
mobile/e2e/run.sh android     # or: mobile/e2e/run.sh ios
mobile/e2e/run.sh android mobile/e2e/flows/07-expense-detail.yaml
```

## Driving the app by hand

With `e2e/up.sh` running, `adb` and `maestro` on `PATH`, and an Android emulator booted with Expo Go installed (`pnpm --filter mobile exec expo start --go --android` installs it):

```bash
mobile/e2e/expo-go/open.sh                  # connect Expo Go and sign in as Dev User
mobile/e2e/expo-go/open.sh groups           # the same, then open a route from src/app
```

It starts Metro on 8082 (`E2E_METRO_PORT`), or reuses one this checkout already runs there, and replaces any other server or person Expo Go remembered. `e2e/down.sh` stops that Metro too. To tap by label, run a throwaway Maestro flow with `appId: host.exp.exponent`.

## Store screenshots

Dispatch `e2e-mobile.yml` with `store_screenshots=true` for [Android](../store/README.md) or
`ios_store_screenshots=true` for [iOS](../store/screenshots-ios.md).
Both flows seed the App Review ledger. Android captures five raw Play Store screenshots
in light mode with a clean status bar.

## Adding a flow

- Prefer a stable label or text regex. Add a `testID` only when the control has no stable label, and keep that change in its own commit.
- iOS merges tappable row labels. Android exposes separate text nodes. Put `collapsable={false}` beside a plain line’s `testID` so the person and amount stay under that view.
- After opening a pushed screen, wait for a locator unique to it. The previous list can still contain the row label.
- Use `More actions` as the group screen marker.
- Warm the keyboard after tapping the field and before the first `inputText` or `eraseText`.
- Investigate failures that disappear on a retry.

## Android

A cold APK build has taken around twelve minutes before flows begin.

- **Lost tab tap**. An initial Groups tap after Home loaded left the app on Home. Every tab uses `open-tab.yaml`, which waits for the target screen marker and taps once more on Android if it is missing.

## iOS, on request only

Shared flows are intended to work on iOS. A full green iOS run is unverified.

Start iOS by hand: `gh workflow run e2e-mobile.yml --ref <branch> -f ios=true` (add
`-f flows=01-connect,13-join` for a few flows). It needs five macOS runners.

- **Typed text loss**. A slow first key press sometimes left only the first letter. Warming the keyboard can hide the condition.
- **Lost Back tap**. In flow 20, UIKit received a Back tap and the app stayed on the same screen.

## Not covered, and why

- The suite checks notification preferences. Push delivery is outside its coverage.
- The headless camera has no representative scene for receipt capture or scanning QR codes.
- Real provider consent and browser agent consent require screens outside the app that the suite does not drive.
- The suite opens deep links directly. Tapping one in Messages would require driving a second app.
- One-row unread dots can disappear before Maestro finds them. The iOS tab accessibility label omits the unread badge.
- The platform share sheet exposes the exported CSV filename only.

## Screen tour

```bash
gh workflow run e2e-mobile.yml --ref <branch> -f screen_tour=true
gh run watch
gh run download <run-id> -n screen-tour-large-light -D /tmp/tour/large-light
```

```bash
E2E_TOUR_PROFILE=small-bigfont mobile/e2e/tour/run.sh
```
