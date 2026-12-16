# iPhone screenshots

The five App Store screenshots are captured on an iPhone 18 Pro Max simulator from the local
App Review ledger. Android pictures must never stand in for iPhone ones.

## What App Store Connect asks for

From [App Store Connect, screenshot specifications](https://developer.apple.com/help/app-store-connect/reference/app-information/screenshot-specifications/),
read on 2026-12-01. The line on what an app must have:

> To submit your app, you must provide screenshots for the following required display sizes:
> iPhone: At least one screenshot for iPhone with Dynamic Island (medium display).

The requirement on the large Face ID entry:

> Required if app runs on iPhone and screenshots for iPhone with Dynamic Island (large display)
> aren't provided

**So two sets are needed: medium Dynamic Island, and large.** A large Dynamic Island set meets the
second line. One phone is enough to make both: `store:compose` draws the 1206 x 2622 and the
1320 x 2868 composition from the same five pictures.

Accepted portrait sizes of the phones that can take them:

| Display | Pixels |
| --- | --- |
| Dynamic Island (medium) | 1206 x 2622 or 1179 x 2556 |
| Dynamic Island (large) | 1320 x 2868, 1290 x 2796 or 1260 x 2736 |
| Face ID (large) | 1284 x 2778 or 1242 x 2688 |

- 1 to 10 screenshots for each size, with no alpha channel: "Images can't include alpha channels or
  transparencies."
- **iPhone Duo** is not taken here: "Starting in April 2027, screenshots will be required for any
  app using the iOS 27.1 SDK or later."
- **iPad is not required**: `supportsTablet` is false in `../app.config.ts`.

## The five screens

The same five as the Android set, from the App Review account, in this order.

| File | Screen |
| --- | --- |
| `01-home.png` | Home, with the people and their balances |
| `02-group.png` | Sunset apartment, opened at the top, totals on **All time** |
| `03-split.png` | Add expense in Sunset apartment: "Groceries", 96, the split panel open on **Equally**. Cancel afterwards |
| `04-currency.png` | Kyoto trip, opened at the top, totals on **All time** |
| `05-settle-up.png` | Settle up with Noor Haddad, the Sunday suppers suggestion chosen. Do not record it |

## Generate from CI

Manually run `.github/workflows/e2e-mobile.yml` with `ios_store_screenshots` enabled. The workflow
builds the iOS app, starts the local harness with the App Review ledger, captures all five screens,
and uploads the `ios-screenshots` artifact.

Download the artifact and copy its five PNGs into `mobile/store/raw/ios/`, keeping the names in
“The five screens” above. Then run:

```sh
pnpm --filter mobile store:compose
pnpm --filter mobile store:check
```

The command refuses a missing or extra file and a size that is not in the table. It writes
`store/ios/medium` and `store/ios/large`, and `pnpm --filter mobile store:check` then checks both.
Upload each folder to its own display size.

## Manual fallback

On an iPhone, sign in to the official server with **Continue with email** and the review address
given in App Store Connect's App Review information; enter the six-digit code where it asks for the
password. Set light appearance, enable Do Not Disturb, open Activity once, then capture the five
screens above with no keyboard, notification, or server address visible. Copy the PNGs into
`mobile/store/raw/ios/` and run the compose and check commands above.

This path was tested with synthetic pictures of 1206 x 2622, 1260 x 2736 and 1320 x 2868, and never
with a real iPhone.
