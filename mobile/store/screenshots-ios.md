# iPhone screenshots

A person with a phone runs this, from a TestFlight build. iOS is not built in CI and no run of the
Android suite is green on iOS, so there is nothing here a machine can fill in — and an Android
picture must never be uploaded as an iPhone one: Apple checks the size, and a reviewer notices the
status bar.

## The sizes Apple accepts today

From [App Store Connect, screenshot specifications](https://developer.apple.com/help/app-store-connect/reference/screenshot-specifications/),
read on 2026-12-01:

- **Required:** at least one screenshot for **iPhone with Dynamic Island (medium display)**. Those
  phones are the iPhone 16, 16 Pro, 17, 17 Pro, 15, 15 Pro and 14 Pro, and they shoot
  **1206 × 2622** or **1179 × 2556** pixels in portrait. The app is portrait only
  (`orientation: "portrait"` in `../app.config.ts`), so the landscape figures never apply.
- **1 to 10 screenshots per device size**, in `.jpeg`, `.jpg` or `.png`, and **no alpha channel**.
- **iPad is not required**, and not possible: `supportsTablet` is false, so App Store Connect never
  asks for the 13-inch pictures. This is the whole reason the flag is off in version 1.
- A larger iPhone's pictures (1320 × 2868 or 1290 × 2796) are accepted as well, and App Store
  Connect scales them down for smaller devices, but they do not replace the required medium size.
  Take the five on a medium phone and the requirement is met exactly.

## The five screens

The same five as the Android set, in this order, so the two stores read alike:

1. **Home** — the headline net position, the "you owe / you're owed" line, and the rows of people
   with their balances in each currency.
2. **A group with balances** — Lisbon trip: the member count under the name, your position as
   sentences, and the expense list.
3. **The expense editor with a split open** — a description, an amount, and the share of every
   person, so the "six ways to split" is visible rather than claimed.
4. **Settle up** — the suggestion for one person and the fields of a recorded payment.
5. **Activity** — the feed for today, with no unread badge on the tab bar.

Name them `ios/01-home.png` and so on, and commit them next to the Android ones.

## Getting the seed state onto the phone

The ledger in the pictures is the one `api/cmd/seed` writes: three groups, people with balances in
five currencies, a receipt, a recurring rent and a conversion. Two ways to reach it from a
TestFlight build, in order of preference.

### 1. The review account on the official server

If issue #24 has landed, the production server has an account that is already seeded, and a
TestFlight build opens on it: the connect screen offers `getchipin.app` and **Continue**. Sign in
with the App Review account, and the five screens are there.

Turn on **Do Not Disturb** first, so no notification drops over the app, and charge the phone above
half, so the battery icon does not read empty. iOS has no equivalent of Android's demo mode, so the
clock and the carrier are real.

### 2. Your own server, over a `.local` name

A store build accepts plain `http://` only towards `localhost`, `127.0.0.1`, `10.0.2.2` and
`.local` names (`../README.md`, "Default server and HTTPS in release builds"), and iOS keeps
`.local` working through `NSAllowsLocalNetworking`. So the end-to-end stack is reachable from a
phone on the same network:

```bash
e2e/up.sh                 # API, web origin and the fake rates server
e2e/reset.sh              # writes the seed data the screenshots expect
```

On the phone, open the TestFlight build, tap **Use my own server**, and enter the machine's mDNS
name and port: `http://<machine>.local:15173`. A local-bypass server signs the app in without a
provider, so there is no Google account to have on the phone.

## Taking and moving the pictures

1. Press the side button and the volume-up button on each of the five screens.
2. AirDrop the five pictures to the Mac, or open Photos and share them to the Files app.
3. Check each one at full size: no keyboard, no notification, no banner, no server address, and no
   red badge on the Activity tab (open Activity once before starting; visiting it marks the feed
   read).
4. Copy them into `ios/` as `01-home.png` … `05-activity.png`. The pictures straight out of the
   phone are already one of the accepted sizes; `pnpm --filter mobile store:check` refuses a
   screenshot of another size, and an alpha channel.
