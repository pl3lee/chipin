# ChipIn web experience

Make adding an expense, seeing who owes whom, and settling up fast.

## Visual direction: "receipt paper"

Use a warm, calm, precise paper-ledger style.

- Use warm off-white pages (`oklch(0.985 0.006 85)`) and white cards with 1px warm
  borders (`oklch(0.91 0.01 85)`) in light mode. In dark mode use warm charcoal pages
  (`oklch(0.18 0.008 75)`) and lighter cards. Reserve soft shadows for floating layers.
- Form fields (text inputs, amount fields, selects) draw a 1px border with at least 3:1 contrast
  against both the field fill and the page, in light and dark mode; cards keep their hairline.
- Pair money colors with words. Use green for money owed to me, terracotta for money I owe, and muted ink for settled balances or expenses I am outside of.
- Set display and headings in Bricolage Grotesque at 600 with tight tracking, body and UI in Geist, and amounts in tabular Geist Mono. Large balance figures use tabular Bricolage Grotesque.
- Use 10px card radii, 8px control radii, pill-shaped chips and avatars, eight deterministic warm avatar colors with a dashed outline for placeholders, and Lucide category icons in tinted 32px rounded squares.
- On web, use 150ms ease-out for hover and sheet entry and keep numbers static. Mobile sheets meet the bottom edge, enter in 250ms eased out and leave in 200ms eased in, with a fading backdrop. Respect both platforms' reduced-motion settings and fade the mobile panel when reduced motion is on.
- Use a receipt-style date stub with the abbreviated month over the day in lists.

## Simplicity rules

These rules win over anything below when they conflict.

1. Say each fact once per screen.
2. Use sentences for status and reserve small uppercase labels for month headers.
3. Use one level of containers and separate sections with whitespace and hairlines.
4. Keep one primary action visible and put secondary actions behind a menu or More.
5. Show the common case first and keep advanced options collapsed.
6. Give people one short line of help where a choice requires it.
7. Reserve color for money I owe or am owed and use ink or muted ink elsewhere. Omit status dots.

## Layout

At 1024px and up, use a 248px sidebar and a single content column up to 880px wide.

On tablets, center the phone layout in a 640dp column and cluster the tabs beneath it.

Mobile conventions, applied on every screen:

- **Dates.** Use Today and Yesterday in place of dates, and use calendar dates for earlier days.
- **List rows.** Keep group and friend names whole, with the balance label, amount and approximation stacked beside them. On narrow screens or with larger text, place the balance in a sentence below the name.
- **Footers.** Give the primary button the remaining width beside an optional ghost action, and truncate labels on one line.
- **Keyboard.** On edge-to-edge Android, position the footer above the reported keyboard inset and scroll the focused field clear of both.
- **Feedback.** Use the same notice card for success and failure, alerts for decisions, and a shared toast for feedback that must survive navigation. Announce it to screen readers and show it above the safe area for five seconds with up to two actions.
- **Expense edits.** Undo restores the previous draft only if it has stayed current and leaves receipt changes in place.
- **Touch targets.** Every chip, pill, row action and icon button is at least 44dp tall.
- **Headers.** Keep headers at least 44dp tall. In pushed screens, align the subtitle with the title beside the back chevron and use 24pt action icons in 44dp targets.
- **Modal forms.** Keep the shared title and 44dp Cancel header in loading and failure states, guard changed new groups on browser Back and mobile swipe, and keep the form open during creation.
- **Money inputs.** Use the same mono type as displayed amounts.
- **Status words.** A label that starts a line is sentence case: "Settled up", "You owe",
  "You are owed". Counts of people say "people", never "members".
- **Section labels.** Use muted 14pt sentence case with an 8dp gap below.
- **Lists.** Use one card with hairlines for overview lists and unboxed ledger rows with hairlines on the 20dp gutter.
- **Empty states.** End the title with a full stop.
- **Settings.** Use unboxed sections, a single hairline between sections and full-width rows with chevrons for navigation. Space form fields with whitespace and omit section labels that repeat the screen title.

### Sign-in

Use Apple's branded button on both clients. Open Apple's native sheet on iOS and the browser sheet on Android.

Keep email errors beside the current field without clearing input, delay resend for 60 seconds, submit on the sixth pasted digit, reset to the address step on reload, and carry the invite with the code.
The code screen says “We sent a code to <address>. It expires in 10 minutes.”

On mobile, use pushed, autofocus-enabled screens with address and one-time-code autofill, the appropriate keyboards, and Back to the retained address.

Both clients show each provider only when the server offers it.

The App Review reviewer signs in through the email form with the review address and the fixed code
from App Review Information; nothing on the screen points to it.

### First run (web and mobile)

Keep every screen and API call available while onboarding is unfinished.

On mobile, use an introduction pager of at most three pages with accessible page indicators and only the visible page exposed to screen readers. Back moves one page at a time and exits from page one. Disable the iOS swipe and let Settings replay the introduction without restarting setup.

On mobile, default currency from the phone locale, offer the notification switch only before the first permission request and outside the invite path, and clear setup from the back stack on finish.

On both clients, keep setup dismissal per person on the device. The Home card can reopen About you independently and disappears permanently on dismissal or completion.

Keep completion idempotent and person-scoped, and retry a failed completion at the next mobile launch.

On mobile, preserve the invite through About you and restore it after an app restart before opening the join screen.

### Home `/app`

- Render the net position in the headline. On mobile, make the converted subtotal notice a 44dp action that exposes the rate date and amounts.
- Both clients render distinct rows for same-name people, including accessible placeholder identification, and sort nonzero balances largest first.
- Let people reveal settled friends and offer group creation, expense entry and Splitwise import in the empty state.

### Group `/app/groups/:id`

- Preserve the group expense list through pagination errors, distinguish unavailable groups from retryable errors, and provide the archive Undo and deletion guard. For a 404, show “This group is not available.” with a link to Groups.
- Show the sharing card only on the first visit after creating a group and dismiss it after a successful share or copy. For placeholders, use “Share a link so {names} can join.”
- On mobile, show debts and spending in Balances & totals and keep member balances, simplify preview and removal guards in Settings.
- Failed refreshes keep cached section data visible.
- Expenses that still need your confirmation float to the top of the expense list.

### Friend `/app/friends/:id`

- On mobile, show each currency's direction in the friend balance sentence and summarize each group or direct source once under it.
- When a friend's history spans multiple pages, open All expenses filtered to that person.

### Friends `/app/friends`

Classify friends by per-currency balances without netting, and place people with both directions under **Owes you** while showing both amounts.

Ask before discarding a changed Add friend form. Close an unchanged form immediately. The save notice reads “<name> is on your list. Add an expense with them, or share an invite so they can sign in.”

### Activity `/app/activity`

Label money rows by their personal effect or event type. Use signed lent, borrowed, sent and received amounts. Show neutral unsigned totals for removed and zero-effect rows, and a line amount for claims. Use live subject amounts while accessible and recorded amounts for deletions, claims and inaccessible subjects.

### Search `/app/expenses`

Each chip removes only its own filter. Mobile exposes the same search and filtering, with CSV export in the header share action and disabled while the date range is reversed.

### Expense detail (sheet, URL `?expense=<id>` on any app page)

Web opens expense detail as a URL-addressable sheet without leaving the current page. Mobile opens full-screen detail and puts edit, duplicate and confirmed deletion in the action sheet. Lock that menu during deletion and close only the detail that initiated it.

Show sender and recipient under **From** and **To** with an arrow between them. Keep the amount neutral for other group members.

On mobile, keep the claim checklist above shares with fixed-height rows and full-row toggles. Offer the long-press and explicit person pickers, and keep failed batch changes selected so a retry writes only outstanding changes.

### Expense editor (dialog, opened from anywhere)

Open the editor in under 100ms, keyboard-first, with the common fields visible and advanced choices collapsed.

1. Both clients show one chip for a group and person chips for direct expenses. Confirm before removing a group with itemized lines or tax, and keep the original detail in the back stack when duplicating.
2. Keep category beside description, the evaluated amount inside the amount field, and payer and split controls inline. Show an optional, explicit rate switch when a usable quote is available and put notes, receipt and recurrence under More.
3. On mobile, keep the save actions on one line at the largest text size and allow the editor to close while a frozen draft saves.
4. Place errors at their fields or at the top for general errors. Expand the relevant panel, focus the invalid control and announce its error once.

### Settle up (dialog on web, modal on mobile)

Shows my suggestions in context (group/friend/all), with an **Other payment** action for a manual payment. The rows and that action wait for my identity, and the rows stay behind their skeleton until it arrives so none can read backwards; in a group the action also waits for the group's currency. A failed read of my identity, my friends, my groups or the balances shows one error with **Try again**, which refetches those reads and never the payment. An edit whose identity read fails says "ChipIn couldn't load your account." beside **Try again**. An edit names the read its parties come from — "ChipIn couldn't load your friends." for a direct payment, "ChipIn couldn't load this group's members." for a grouped one, with **Try again** beside the sentence — keeps the recorded parties in the pickers with the amount and note usable, and offers no choice outside them until that read returns; the friends list never stands in for a group's members, pending or failed. A group's balances row opens it with **Settle up**, named "Settle up with {name}" for assistive tech. The manual form starts without the previous suggestion's group. Pick a suggestion and the amount is prefilled (editable, partial payments allowed), with currency, date and note; clicking the row that is already picked changes nothing.

Label the direction switch “I paid {name}” and “{name} paid me”, with “I paid them” and “They paid me” before selection.

When the debt is known, one line with the other person's avatar names it ("Avery owes you $173.34" in the owed colour, "You owe Avery $173.34" in the owe colour), with a text action "Use $173.34" at the right that fills the amount.

One validation in packages/core returns the reason both clients show under the disabled button, with the button's accessible description on web and its accessibility hint on iOS: "Enter an amount to continue", "Pick who you paid", "Pick who paid you", and the amount errors in the same short style. When the amount is valid the button names it ("Record $200.00 payment"; "Record payment" while empty and disabled, "Save payment" when editing).

Warnings never block, both from packages/core: paying more than the settling amount shows an amber box with a warning icon ("That is $26.66 more than Avery owes", or "more than you owe Avery"); a future date shows "This date is in the future." under the date.

Before a group's details load, use the group-level warning "This payment increases the balance in this group."

After recording, the form closes at once and a toast in the app's inverse colours (dark on the light theme) with a mint check says the balance the payment leaves behind, computed in core. The scope is the payment's own: directly with one person, or inside one group. A direct or unsimplified payment names the pair ("Recorded · You owe Avery $26.66 now", "Recorded · Avery owes you $100.00 now", "Recorded · You owe Alex Chen $580.31 in Maple Street now"), where a lookup that loaded and found no row for that person and currency means the payment itself is the new balance, so a first $100 payment to Sam reads "Sam Rivera owes you $100.00 now". A simplified group names my net there, because the server spreads the money across the whole group: "Recorded · You owe $20.00 in Trip now". The scope is the payment's, never a cross-group total. When the payment settles to zero it reads "You and Avery are settled up", or "You are settled up in Trip"; when the payment is not mine, or the balances or the group did not load, it is just "Recorded". The money in it is set in the money face and the announcement says the whole sentence. Web uses its own toast, mobile the shared one.

Editing has no balance line, **Use** or overpay warning: the suggestions already count the payment being edited, so they are not the balance before it. The future date warning still shows.

Cancelling, Back, the iOS swipe (mobile) and dialog close (web) ask before discarding a changed form: "Discard this payment?" with **Discard** (destructive) and **Keep editing**. Mobile asks through the router's removal prevention, so the native sheet swipe is covered, and Discard continues the navigation that was blocked. An unchanged form closes at once. The screen is "Settle up" everywhere.

### Convert balances (web and mobile)

- Expose **Convert balances** in the mobile friend sheet and on group balances. Keep the mobile action disabled until the target is known and clear any old preview when the scope is already in that currency.
- On mobile, confirm in the preview itself. Keep the source balances, resulting balance and rate dates visible, and expose Undo and View on success.

### Settings `/app/settings`

Show a circular photo in the profile editor with actions to choose,
replace or remove it. Save photo changes immediately and independently
of unsaved name and currency edits. Keep the previous photo on failure.
Use initials when a photo is missing or cannot load.

On iPhone, use native tabs with the system appearance and an unread
Activity badge. Keep the five destinations and the settings route.
Label the last tab Account on mobile and show the member's circular
photo when available, with a person icon as fallback. Android keeps
its existing tab navigator. The web shows the photo in the account menu.
If a photo saves but the profile cannot refresh, offer to retry the
refresh without repeating the upload or removal.

On mobile, guard unsaved Profile changes on Back, keep picked currency pending until Save changes, and use a pushed Sign-in methods screen with last-method protection and row-local provider errors.

Keep the import preview’s current mapping visible alongside the editable placeholder names, resolve the “paid by” line using that mapping, and keep the mobile import action and its errors pinned to the sheet footer.

### Notifications (mobile only)

If notification permission is still unasked, ask once after the first successful group creation,
join, or reminder. Never ask at launch.

### Policy and support `/privacy`, `/terms`, `/support`

Public pages: no sign-in, rendered on the server, and the BFF does not proxy them to the API. One
readable column (max 46rem), body text at 0.95rem with roomy leading, Bricolage Grotesque headings,
"Last updated: December 12, 2026" under the title, and short sections separated by whitespace —
no cards, no boxes, no explanatory hero. The ChipIn wordmark at the top links back to `/`; the
footer carries the support address and the same three links. Light and dark follow the system
theme. `/support` is the store's support URL: the email, GitHub issues and a short FAQ (what
ChipIn is, how to delete the account, how to get data out, how to self-host, whether it moves
money, and how to report content or block someone). `/terms` has an **Acceptable use** section:
ChipIn has no tolerance for objectionable content or abusive behaviour; report it from the app;
reports to getchipin.app are reviewed within 24 hours, and content that breaks the terms is
removed; a self-hosted server's operator handles its own reports. `/privacy` says what a report
stores and that it may be sent to the operator's notification channel, and that a block is seen
only by the blocker. The privacy page's Analytics and crash reports section names the official United States
PostHog destination for getchipin.app and the independent destination a self-hosted operator can
choose, with one provider for events and errors, either a PostHog-compatible destination or
an OTLP collector, or no provider when the operator turns them off, structured logs on a
separate switch, and a fresh install sending nothing until its operator configures one with no
fallback to the
official project. It lists the expanded fixed-name product events, structured logs and cleaned
error reports with their platform data and the limits on what they carry, and describes masked
session replay as off by default behind the Settings switch **Share masked session replays**,
shown on the web and in a verified mobile build only when the connected server advertises a
non-zero replay rate through PostHog, and standard mobile builds keep replay and its switch off, with
consent scoped to that server, that account and that device and fresh consent for the new
destination after a destination change, server-set sampling, stopping
on sign-out, a server change or a sensitive screen, and no recording of sign-in, invite and
claim, receipt or editor screens.

### Report and block (web and mobile)

Keep report and block actions in existing menus. Confirm blocking, offer Undo, hide blocked comments and exclude them from counts, and place refusals beside the action that failed. Use “You can't add this person.” for a blocked write.

Show **Blocked people** in Settings for every account, including the App Review account.

### Delete account (Settings, web and mobile)

Settings ends with a **Delete account** section, below everything else and away from the everyday
controls: one muted line ("Delete your account and sign out everywhere.") and a destructive
**Delete account** button (mobile: a destructive Settings row that opens a native screen).

The button opens a confirmation dialog (mobile: a native sheet/screen) titled "Delete account?".
It says what happens in plain sentences, no legal paragraph:

- "Your name, email and photo are removed. Everything you shared stays: groups, expenses, payments
  and comments keep their history, and the people you shared them with keep the same balances."
- "You stay in shared groups as **Deleted user**. Someone you owe can still record a payment to
  settle up."
- "Groups nobody else ever shared are deleted with their expenses. Your connected agents
  and recurring expenses are removed, and you are signed out everywhere."
- "You cannot undo this. You can sign up again later with the same account, and you start
  fresh."

Keep Cancel as the only other action. Treat surrounding whitespace as invalid and prevent Enter from submitting an invalid confirmation.

After a 204 the web app clears its session cookie and lands on `/account-deleted`, a public
confirmation page headed **Your account was deleted.**, with one line that the person is signed out
everywhere and can sign up again with the same account, one card that the shared expenses
stay as **Deleted user**, and **Back to ChipIn** as the only way on. The mobile app clears its stored
token and shows the same sentence above the sign-in buttons. Both keep the notice off the everyday
sign-out path.

### Account deleted `/account-deleted`

Public, signed out: the confirmation page described above. It never asks for a session, so a
person who deleted their account and then rejoins the page in another tab sees the same sentence.

### Deletion requests without the app `/delete-account`

A public page (no sign-in) for the Google Play listing: what deletion removes and what stays, the
in-app path ("Settings → Delete account", with the web and mobile steps), and the fallback — if you
cannot sign in, email **support@getchipin.app** from the account's email address and the account is
deleted for you. Linked from the landing page footer.

### Join `/join/:token`

- Preselect a placeholder only for a unique exact name match. On mobile, keep the invite server across paste and deep links, and let a failed pasted preview return to editing.
- On mobile, preview a valid pasted invite before continuing, fetch group details only on the signed-in current server and confirm before switching servers. Keep the helper “Paste the invite link. It works whether or not you are signed in.” and the cross-server preview “This is a different server. You will sign in there, and nothing is sent from this one.”

### Open in the ChipIn app (web, phone browsers only)

Offer the app on the landing page for a well-formed invite token. Link to the App Store on iOS and make the app link carry the page's own origin.
Add a Play Store link only once the Android app is available there.

### Invite from another server (mobile)

Normalize the invite's server like a connect address. For another server or a first connection, show the destination and any sign-out consequence, wait for confirmation before contacting it, and verify it before signing out or switching. Preserve the invite through sign-in, leave the current state on Cancel or failure, and apply the connect screen's HTTP policy.

### Connected agents (Settings → Agents, web and mobile)

Show connection scopes, connection and last-used dates, and the empty-state title “No agents connected yet.” Use native rows and share the endpoint on mobile.

The Claude Code copy template is `claude mcp add --transport http chipin https://<host>/mcp`.

### Approve a device `/device` (web) and sheet (mobile)

On mobile, present device approval in a native sheet with a capitalizing keyboard and a camera action that fills the code from an approval QR link.

## Connect screen (mobile)

On first launch, offer the official server in store and preview builds and an empty address in development. Wait for the person to act before probing. Preserve the entered address on Android Back and confirm before dropping an invite when changing servers.

Normalize pasted addresses to their origin and verify the server at `GET <origin>/v1/server` before remembering it and starting sign-in. In release builds allow plain HTTP only for local hosts. Distinguish unreachable, invalid and outdated servers, offer Retry for the official server, and explain invite-only signup once. Classify network and
5xx failures as unreachable, non-200 responses and invalid ChipIn metadata as invalid, and
versions below the supported minimum as outdated.

## Interaction rules

- Apply toast feedback and available destructive Undo across mutations on both clients.
- Wait for server confirmation and invalidate affected queries after success. Use optimistic updates only
  for comments, marking read, and web per-person item claims and unclaims.
- Support `G` then `D`, `A`, or `E` for navigation. Escape closes the active layer.
- Show content-shaped skeletons and omit spinners during initial page-content loads.
- Point empty states to a useful next action when one exists. It may already be on the screen.
- Use the platform's `Money` component for ordinary amounts and the shared currency formatter
  for inline text or inputs.
- Use semantic buttons, associated labels, visible focus, and signals beyond color. Keep mobile touch targets at least 44dp.
