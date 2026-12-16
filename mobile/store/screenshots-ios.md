# iPhone screenshots

A person with one iPhone runs this, from a TestFlight build. No iOS run is green in CI, so nothing
here is automated, and an Android picture must never stand in for an iPhone one.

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

## Steps

1. Sign in on the official server with **Continue with email** and `review@getchipin.app`. Enter
   the six-digit code provided in App Store Connect where it asks for the password; no mailbox is needed.
2. Set the light appearance, turn on Do Not Disturb, and charge the phone. Open Activity once, so no
   badge shows on the tab bar.
3. Take the five pictures: side button and volume up.
4. Look at each one: no keyboard, no notification, no server address.
5. Copy the five files, with the names above, into `mobile/store/raw/ios/`.
6. Run `pnpm --filter mobile store:compose`.

The command refuses a missing or extra file and a size that is not in the table. It writes
`store/ios/medium` and `store/ios/large`, and `pnpm --filter mobile store:check` then checks both.
Upload each folder to its own display size.

This path was tested with synthetic pictures of 1206 x 2622, 1260 x 2736 and 1320 x 2868, and never
with a real iPhone.
