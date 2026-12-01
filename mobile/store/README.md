# Store listing assets

Everything the App Store Connect and Google Play listings take, in the form the consoles want it.
The text is in [listing.md](listing.md), the age rating and copyright facts in
[questionnaire.md](questionnaire.md), the iPhone screenshots that need a real device in
[screenshots-ios.md](screenshots-ios.md), and the data answers in
[../docs/store-privacy.md](../../docs/store-privacy.md). Whoever fills in the consoles is the one who
clicks upload; nothing here talks to Apple, Google or Expo.

## Files

| File | Console field | Size and format | Limit and where it comes from |
| --- | --- | --- | --- |
| `../assets/icon.png` | iOS app icon, light, and the default icon | 1024x1024 PNG, no alpha | [Apple, app icons](https://developer.apple.com/design/human-interface-guidelines/app-icons) (1024x1024, square, unmasked) and [App Store Connect](https://developer.apple.com/help/app-store-connect/reference/screenshot-specifications/) ("Images can't include alpha channels or transparencies") |
| `../assets/icon-dark.png` | iOS app icon, dark | 1024x1024 PNG | Same page: iOS takes default, dark and tinted variants |
| `../assets/icon-tinted.png` | iOS app icon, tinted | 1024x1024 PNG, greyscale | [Xcode, app icon variants](https://developer.apple.com/documentation/xcode/configuring-your-app-icon) ("Provide your tinted app icon as a grayscale image") |
| `../assets/android-foreground.png` | Android adaptive icon, foreground | 1024x1024 PNG, transparent, every pixel inside the safe circle | [Android, adaptive icons](https://developer.android.com/develop/ui/views/launch/icon_design_adaptive): 108x108 dp layers, and the safe zone is a circle 66 dp across |
| `../assets/android-monochrome.png` | Android themed icon | 1024x1024 PNG, transparent | Same page: one monochrome layer, tinted by the launcher |
| `#F7F2E8` in `app.config.ts` | Android adaptive icon, background | colour | Same page: the background layer |
| `../assets/splash-icon.png` | Splash screen, light | 1024x1024 PNG, transparent, drawn at 180 pt | [expo-splash-screen](https://docs.expo.dev/versions/v58.0.0/sdk/splash-screen/): `imageWidth` is in points |
| `../assets/splash-icon-dark.png` | Splash screen, dark | Same | Same |
| `play-icon.png` | Play Store icon | 512x512 PNG, colour type 6, every pixel opaque, under 1024 KB | [Play, preview assets](https://support.google.com/googleplay/android-developer/answer/1078870): 32-bit PNG with alpha, 512 by 512, 1024 KB at most; [icon design](https://developer.android.com/distribute/google-play/resources/icon-design-specifications): a full square, Play adds the corner radius and the shadow |
| `feature-graphic.png` | Play feature graphic | 1024x500 PNG, no alpha | [Play, preview assets](https://support.google.com/googleplay/android-developer/answer/1078870): JPEG or 24-bit PNG without alpha, 1024 by 500 |
| `android/01-home.png` … `android/05-activity.png` | Play phone screenshots | 1440x3120 PNG | [Play, preview assets](https://support.google.com/googleplay/android-developer/answer/1078870): 2 to 8 screenshots, PNG or JPEG, 320 to 3840 px a side, up to 8 MB, the longest side at most 2.3 times the shortest |
| `ios/medium/01-home.png` … `ios/medium/05-activity.png` | App Store iPhone screenshots, medium | 1206x2622 or 1179x2556 PNG, no alpha | [Apple, screenshot specifications](https://developer.apple.com/help/app-store-connect/reference/app-information/screenshot-specifications/): "You must include at least one screenshot" of the medium Dynamic Island size, 1 to 10 per size |
| `ios/large/01-home.png` … `ios/large/05-activity.png` | App Store iPhone screenshots, large | 1320x2868, 1290x2796, 1260x2736, 1284x2778 or 1242x2688 PNG, no alpha | Same page: the large Face ID size is "Required if app runs on iPhone and screenshots for iPhone with Dynamic Island (large display) aren't provided" |

### Why the emulator's 1440x3120 is accepted

Play's rule is that the longest side is "not more than 2.3 times as long as the minimum dimension"
([preview assets](https://support.google.com/googleplay/android-developer/answer/1078870)).
3120 / 1440 is 2.17, under the limit, so the Pixel 7 Pro emulator needs no `wm size` override. The
screenshot job prints `adb shell wm size` so the run's log records the resolution it used.

## How the images are made

One SVG per image, in [`../assets/src`](../assets/src) for the app and in [`src`](src) for the two
Play images. The renderer is pinned, not installed globally:

```bash
pnpm --filter mobile assets:render   # @resvg/resvg-js 2.6.2, a dev dependency
pnpm --filter mobile store:check     # sizes, alpha channels, and the counts in listing.md
```

The output is a pure function of the sources: a second run writes the same bytes. Updating a PNG by
hand is pointless, because the next render replaces it.

The light icon is opaque and reaches every edge of its square. iOS draws the rounded corners; an
icon that carries its own corners shows a doubled edge, and App Store Connect rejects the alpha
channel that such a corner needs. The mark is still the receipt with the check, measured back out of
the `icon.png` this replaces: the card, the border, the two ruled lines and the stroke of the check
sit within a few pixels of where they were.

The adaptive foreground keeps every pixel inside the safe circle: the inner 66 dp of the 108x108 dp
layer is a **circle of radius 33 dp**, which at 1024 px is radius 313 around the centre. The card's
corners, stroke included, sit 306.8 px out, so a round launcher mask never cuts them; `store:check`
walks the pixels and fails on any that fall outside. The monochrome layer draws the same three
shapes in one colour for themed icons.

The dark splash puts the dark card, the bronze border and the mint check on `#171512`, the same
colours as the app's dark theme (`../src/theme/tokens.ts`), so the receipt reads on a dark screen.

## Decisions

- **No alpha on the App Store icon.** Apple masks the corners itself, so a rounded icon with
  transparency is refused on upload.
- **Three iOS variants**, set through `ios.icon` in `app.config.ts`
  ([Expo app config](https://docs.expo.dev/versions/v58.0.0/config/app/)).
- **No tablets in version 1.** `supportsTablet` is false. Nobody has checked the layouts on an
  iPad, and Apple lets an app add iPad later but never remove it, so this is the one decision that
  is hard to undo. It also drops the 13-inch iPad screenshot from the App Store requirements
  ([screenshot specifications](https://developer.apple.com/help/app-store-connect/reference/screenshot-specifications/)).
  Turning tablets on later means checking the layouts, setting the flag, and adding the iPad
  pictures.
- **Android screenshots come from CI**, not from a design tool: `mobile/e2e/store` holds a Maestro
  flow that walks the seeded ledger and takes the five pictures. It lives outside `e2e/flows`, so
  the 25-flow suite never runs it, and the `store-screenshots` job in
  `.github/workflows/e2e-mobile.yml` starts only from a `workflow_dispatch` with
  `store_screenshots=true` (which also skips the flow shards, so taking pictures does not wait for
  them).
- **iPhone screenshots are not taken in CI.** iOS has no green CI run, and a picture from Android
  must never stand in for an iPhone one: [screenshots-ios.md](screenshots-ios.md) lists the sizes
  Apple accepts and the five screens to capture from a TestFlight build. Apple wants a medium set
  and a large set, so this task needs two phones or two simulators.

## Taking the Android screenshots

```bash
gh workflow run e2e-mobile.yml --ref <branch> -f store_screenshots=true
gh run watch
gh run download <run id> -n play-screenshots -D /tmp/shots
```

The runner (`../e2e/store/run.sh`) resets the seeded ledger, sets the light appearance, and puts the
status bar into Android's demo mode: full battery, no notification icons, and the device's own
clock, so the status bar agrees with the times in the feed. The flow opens Activity first, so the tab
bar carries no unread badge, and it closes the expense editor without saving, so the ledger is
untouched. Copy the five files into `android/` and commit them; picture 3 uses Maple Street, whose
two people fit under an uncut description.

Look at each picture before committing it. The one check that catches a bad take is
`pnpm --filter mobile store:check`, which refuses a missing file, a wrong size, a ratio Play would
reject, a Play icon that is not 32-bit, an adaptive-icon pixel outside the safe circle, and an
`ios/` folder missing either the medium or the large set.
