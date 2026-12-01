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
| `#2F5D4B` in `app.config.ts` | Android adaptive icon, background | colour | Same page: the background layer |
| `../assets/splash-icon.png` | Splash screen, light | 1024x1024 PNG, transparent, drawn at 180 pt | [expo-splash-screen](https://docs.expo.dev/versions/v58.0.0/sdk/splash-screen/): `imageWidth` is in points |
| `../assets/splash-icon-dark.png` | Splash screen, dark | Same | Same |
| `play-icon.png` | Play Store icon | 512x512 PNG, colour type 6, every pixel opaque, under 1024 KB | [Play, preview assets](https://support.google.com/googleplay/android-developer/answer/1078870): 32-bit PNG with alpha, 512 by 512, 1024 KB at most; [icon design](https://developer.android.com/distribute/google-play/resources/icon-design-specifications): a full square, Play adds the corner radius and the shadow |
| `feature-graphic.png` | Play feature graphic | 1024x500 PNG, no alpha | [Play, preview assets](https://support.google.com/googleplay/android-developer/answer/1078870): JPEG or 24-bit PNG without alpha, 1024 by 500 |
| `raw/android/*.png` | Not uploaded: the five pictures from CI, unedited | 1440x3120 PNG | The Pixel 7 Pro emulator's own size |
| `android/01-home.png` … `android/05-settle-up.png` | Play phone screenshots | 1440x2560 PNG, no alpha | [Play, preview assets](https://support.google.com/googleplay/android-developer/answer/9866151): 2 to 8 screenshots, 320 to 3840 px a side, up to 8 MB, the longest side at most 2.3 times the shortest. 9:16 and at least four pictures of 1080x1920 or more make them usable in Play's larger placements, and a tagline takes at most 20% of the picture |
| `raw/ios/*.png` | Not uploaded: the five pictures from one iPhone | Any size in `IPHONE_SIZES` (`../scripts/image-targets.mjs`) | [screenshots-ios.md](screenshots-ios.md) |
| `ios/medium/*.png`, `ios/large/*.png` | App Store iPhone screenshots | 1206x2622 and 1320x2868 PNG, no alpha | [Apple, screenshot specifications](https://developer.apple.com/help/app-store-connect/reference/app-information/screenshot-specifications/), quoted in [screenshots-ios.md](screenshots-ios.md) |

## How the images are made

One SVG per image, in [`../assets/src`](../assets/src) for the app and in [`src`](src) for the two
Play images. The renderer is pinned, not installed globally:

```bash
pnpm --filter mobile assets:render   # @resvg/resvg-js 2.6.2, a dev dependency
pnpm --filter mobile store:compose   # the raw pictures under their captions
pnpm --filter mobile store:check     # sizes, alpha channels, and the counts in listing.md
```

The output is a pure function of the sources: a second run writes the same bytes. Updating a PNG by
hand is pointless, because the next render replaces it.

The light icon is opaque and reaches every edge of its square. iOS draws the rounded corners; an
icon that carries its own corners shows a doubled edge, and App Store Connect rejects the alpha
channel that such a corner needs.

The mark is a receipt torn in two along a check: the gap is the check, and the two pieces are the
shares of a split bill. It has one colour, so the light, dark, tinted, monochrome and splash images
are the same shape. `../../web/public/favicon.svg` and `../../web/app/components/brand-mark.tsx`
draw it on the web; change them together.

The adaptive foreground keeps every pixel inside the safe circle: the inner 66 dp of the 108x108 dp
layer is a **circle of radius 33 dp**, which at 1024 px is radius 313 around the centre.
`store:check` walks the pixels and fails on any that fall outside.

The feature graphic says one thing: one bill becomes three shares. It carries no app name and no
mark, because Play shows it next to the icon and asks for no branding that repeats it. The bill and
the middle share survive a square crop.

A composed screenshot is the raw picture, unedited, in a rounded panel under one caption. The
captions and their order are `SHOTS` in `../scripts/image-targets.mjs`. There is no drawn phone,
because Play asks for no device imagery. The Play panel runs off the bottom edge to make the 9:16
shape, and the iPhone panel shows the whole picture.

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
- **Android pictures come from CI**: `mobile/e2e/store` holds a Maestro flow that walks the App
  Review ledger (`e2e/reset.sh -review`) and takes the five raw pictures. It lives outside
  `e2e/flows`, and the `store-screenshots` job in `.github/workflows/e2e-mobile.yml` starts only
  from a `workflow_dispatch` with `store_screenshots=true`, which also skips the flow shards.
- **iPhone screenshots are not taken in CI.** iOS has no green CI run, and a picture from Android
  must never stand in for an iPhone one: [screenshots-ios.md](screenshots-ios.md) lists the sizes
  Apple accepts and the five screens to capture from a TestFlight build. One phone is enough:
  `store:compose` draws the medium and the large set from the same five pictures.

## Taking the Android screenshots

```bash
gh workflow run e2e-mobile.yml --ref <branch> -f store_screenshots=true
gh run watch
gh run download <run id> -n play-screenshots -D /tmp/shots
```

The runner (`../e2e/store/run.sh`) seeds the App Review ledger, sets the light appearance, and puts
the status bar into Android's demo mode: 10:00, full battery and Wi-Fi, no notification icons. Play
asks for that status bar. The flow opens Activity first, so the tab bar carries no unread badge, and
it saves nothing. Copy the five files into `raw/android/`, run `store:compose`, and commit both
folders.

Look at each picture before committing it. `pnpm --filter mobile store:check` refuses a missing
file, a wrong size, an alpha channel, a Play icon that is not 32-bit and an adaptive-icon pixel
outside the safe circle. CI also draws every image again and fails if a committed file differs.
