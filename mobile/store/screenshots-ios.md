# iPhone screenshots

A person with a phone runs this, from a TestFlight build. iOS is not built in CI and no run of the
Android suite is green on iOS, so there is nothing here a machine can fill in — and an Android
picture must never be uploaded as an iPhone one: Apple checks the size, and a reviewer notices the
status bar.

## What App Store Connect asks for

From [App Store Connect, screenshot specifications](https://developer.apple.com/help/app-store-connect/reference/app-information/screenshot-specifications/),
read on 2026-12-01. The page carries two requirement lines, and both apply:

> You must include at least one screenshot

for **iPhone with Dynamic Island (medium display)**, and, for the large phone set:

> Required if app runs on iPhone and screenshots for iPhone with Dynamic Island (large display)
> aren't provided

That second line sits on the Face ID (large) entry, so a large **Dynamic Island** set takes the
place of the large Face ID set. The medium line stands on its own and nothing replaces it.

**So App Store Connect wants two sets: a medium Dynamic Island set and a large set.** That means
two devices or two simulators — one medium phone (iPhone 16, 16 Pro, 15, 15 Pro, 14 Pro) and one
large phone (16 Pro Max, 15 Pro Max, or a large Face ID phone). One phone cannot produce both
sizes, and Apple rejects an image scaled to a size the device does not shoot.

Accepted portrait sizes, as the page lists them:

| Display | Pixels |
| --- | --- |
| Dynamic Island (medium), required | 1206 × 2622 or 1179 × 2556 |
| Dynamic Island (large) | 1320 × 2868, 1290 × 2796 or 1260 × 2736 |
| Face ID (large) | 1284 × 2778 or 1242 × 2688 |
| Face ID (medium) | 1170 × 2532, 1125 × 2436 or 1080 × 2340 |
| iPhone Duo, outer | 1398 × 2034 |
| iPhone Duo, inner | 2007 × 2853 |

- **1 to 10 screenshots per size**, in `.jpeg`, `.jpg` or `.png`, and **no alpha channel**.
- **iPhone Duo** is not taken here: the page says "Starting in April 2027, screenshots will be
  required for any app using the iOS 27.1 SDK or later", and this build does not use that SDK.
- **iPad is not required**, and not possible: `supportsTablet` is false, so App Store Connect never
  asks for the 13-inch pictures. This is the whole reason the flag is off in version 1.
- The app is portrait only (`orientation: "portrait"` in `../app.config.ts`), so the landscape
  figures never apply.

## The five screens

The same five as the Android set, in this order, so the two stores read alike. Take each one on
both phones.

1. **Home** — the headline net position, the "you owe / you're owed" line, and the rows of people
   with their balances in each currency.
2. **A group with balances** — Lisbon trip: the member count under the name, your position as
   sentences, the totals on **All time**, and the expense list.
3. **The expense editor with a split open** — the description, the amount, the six split methods and
   every person's share, framed from the description down. The Android set uses Maple Street (two
   people) for this picture, because five people do not fit under an uncut description; do the
   same here.
4. **Settle up** — the suggestion for one person and the fields of a recorded payment.
5. **Activity** — the feed for today, with no unread badge on the tab bar.

Name them `medium/01-home.png` and `large/01-home.png`, and so on, under `store/ios/`. The folders
are what `pnpm --filter mobile store:check` reads: it refuses a missing set, a file that is not one
of that set's sizes, an alpha channel, and a picture dropped straight into `store/ios`.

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

1. Press the side button and the volume-up button on each of the five screens, on the medium phone
   and then on the large one.
2. AirDrop the pictures to the Mac, or open Photos and share them to the Files app.
3. Check each one at full size: no keyboard, no notification, no banner, no server address, and no
   red badge on the Activity tab (open Activity once before starting; visiting it marks the feed
   read).
4. Copy them into `store/ios/medium/` and `store/ios/large/` as `01-home.png` … `05-activity.png`.
   The pictures straight out of the phone are already the right size; `store:check` refuses a
   screenshot of another size, an alpha channel, and a missing set.
