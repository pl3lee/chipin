# ChipIn web experience

The web app must make the three jobs people come for fast: **add an expense**, **see who owes
whom**, and **settle up**. Everything else supports those.

## Visual direction: "receipt paper"

Warm, calm, precise. It should feel like a well-made paper ledger, not a SaaS dashboard.

- Surfaces: warm off-white page (`oklch(0.985 0.006 85)`), white cards with a 1px warm border
  (`oklch(0.91 0.01 85)`), no heavy shadows (only `0 1px 0` hairlines and a soft shadow on
  floating layers). Dark mode: warm charcoal (`oklch(0.18 0.008 75)`), cards one step lighter.
- Ink: near-black warm text (`oklch(0.22 0.01 75)`), muted text `oklch(0.52 0.015 75)`.
- One accent, deep green "ledger ink" `oklch(0.45 0.09 165)` for primary actions, focus rings,
  selection.
- Money semantics, used only for balances and effects, always paired with words ("you are
  owed", "you owe") so color is never the only signal:
  - owed to you: green `oklch(0.52 0.12 160)`
  - you owe: terracotta `oklch(0.58 0.15 40)`
  - settled / not involved: muted text
- Typography (Fontsource variable packages):
  - Display and headings: **Bricolage Grotesque** (`@fontsource-variable/bricolage-grotesque`),
    tight tracking, used sparingly at 600 weight.
  - UI and body: **Geist** (`@fontsource-variable/geist`).
  - Every amount: **Geist Mono** (`@fontsource-variable/geist-mono`) with tabular numbers, so
    columns of money align. Big balance figures use Bricolage Grotesque with `tabular-nums`.
- Radius 10px cards, 8px controls, full pills for chips and avatars.
- Avatars: initials on a color derived from the person id (8 warm, accessible hues). A dashed
  outline marks a placeholder.
- Category icons: lucide icon in a 32px rounded square tinted by section.
- Motion: on web, 150ms ease-out for hovers and sheet entry; numbers do not animate. On
  mobile a bottom sheet sits on the bottom edge with no gap under it, fades
  its backdrop in place while the panel slides up from the bottom edge, over 250ms eased out, and leaves over 200ms eased in, the panel sliding back down; with
  reduce motion the panel fades instead of sliding. Respect `prefers-reduced-motion` on web and
  the system's reduce-motion setting on mobile.
- Dates in lists: a date "stub" on the left (month abbreviation over day number), like a receipt.

## Simplicity rules

These rules win over anything below when they conflict.

1. **Say each fact once per screen.** A balance shown in a headline is not repeated in a card,
   a strip and a badge on the same screen.
2. **Sentences over labels.** "You owe Alex $780.31" instead of a "YOU OWE" label above a
   number. No uppercase eyebrow labels above page titles ("OVERVIEW", "LEDGER", "3 ACTIVE").
   Small uppercase text is allowed only for month headers in lists.
3. **One level of containers.** No card inside a card, no bordered box around a single row.
   Separate sections with whitespace and hairline dividers.
4. **One primary action per screen**, visible; everything else goes in a `⋯` menu or behind
   "More".
5. **Show the common case; reveal the rest.** Advanced options (multiple payers, split methods
   other than equal, notes, receipt, repeat, filters) stay collapsed until asked for.
6. **No explanatory paragraphs** under titles. Help text appears only where a person is about
   to make a choice that needs it, in one short line.
7. **Color only on money that matters to me** (what I owe / am owed). Everything else is ink or
   muted ink. No status dots.

## Layout

Desktop (≥ 1024px): left sidebar 248px, content max width 880px (a single readable column).

Sidebar, top to bottom: ChipIn wordmark; **Add expense** button (shortcut `N`); nav: Home,
Activity (unread count), Friends, Search; **Groups** heading with the group names (no balance
dots) and "New group"; bottom: account menu (settings, connected agents, import/export, theme,
sign out). Friends are not listed one by one in the sidebar.

Mobile (< 768px): no hamburger needed for primary navigation; bottom tab bar with Home, Groups,
Friends, Activity; a floating **+** adds an expense; account menu from the avatar in the
top bar. The app's Home instead floats a labelled **+ Add expense** pill at the bottom right
above the tabs, at least 44dp tall, with the list padded so it never covers the last row.
On a tablet the app keeps the phone layout inside a 640dp column down the middle of the screen and
the tab bar stays a cluster under it, rather than stretching a phone column across the display.

Mobile conventions, applied on every screen:

- **Dates.** One compact shape in rows, pills and list headers: `Dec 3`, with the year only when
  it is not the current one. One long shape in fields and summary lines: `December 3, 2026`.
  `Today` and `Yesterday` are the only relative words, and they replace the date rather than
  sitting beside it.
- **List rows.** A group or friend row keeps its name whole: the balance sits in a narrow column
  beside it, the label ("You are owed") on one right-aligned line and the amount on the next, with
  the approximate amount under that. A narrow phone, or bigger text, drops the column under the
  name as one sentence instead.
- **Footers.** A fixed bar holds one primary button that takes the rest of the row and, when
  needed, one ghost way out. Labels stay on one line; a label that no longer fits shortens with an
  ellipsis instead of wrapping into the row below.
- **Keyboard.** Edge-to-edge Android paints the keyboard over the window, so a screen pads by the
  height the keyboard reports and a bottom bar lands on its top edge. A form with a bar pinned
  above the keyboard pads its scroll by the bar and the keyboard, and brings a field that takes
  focus to the top of the scroll, so the field being typed into is never behind either.
- **Feedback.** A saved change and a failure use the same notice card (icon, soft background,
  sentence). An alert is only for a decision the person has to make, such as confirming a
  delete. A confirmation that must survive leaving the screen (a conversion, for one) uses the
  toast instead: one message and up to two actions, shown above the bottom safe area for five
  seconds and announced to screen readers. The toast is one shared component (a provider in
  the root layout and a `useToast()` hook showing `{ message, actions }`, plus the amount
  that ends the message when it has one, which it sets in the money face), not a per-screen
  shape. It shows over the app's screens, so a screen shows it after its modal closes.
  Saving an expense uses it too: after **Save** the editor closes and a toast says
  "Added Taxi home · $40.00" (or "Saved …" for an edit) with **Undo** and **View** for
  five seconds. Undo of an add deletes the expense (to the bin, as Delete does); Undo of an
  edit saves the previous version back, unless the expense changed again after the save, in
  which case Undo says so and changes nothing. Undo does not restore a receipt change. The
  row the expense lands on stays tinted for about the toast's lifetime, with a "New" pill
  for an add and tint only for an edit.
- **Touch targets.** Every chip, pill, row action and icon button is at least 44dp tall.
- **Headers.** Every screen header row is at least 44dp tall, whatever it holds, so the title and
  the content under it start at the same height on every tab. A pushed screen puts the back
  chevron before the title, and its subtitle lines up under the title text. Header actions are
  ink icons at 24pt in a 44dp target; a "⋯" menu uses the same icon action.
- **Modal forms.** New group, Join a group, Add expense and Edit expense share one header: the
  display title on the left gutter and **Cancel** as a 44dp text action on the right, in every
  editor state including loading and load failure, so there is always a way out. Settle up is
  a pushed screen with a back chevron; its form pins **Record payment** in a footer bar, and
  New group's **Create group** button is pinned in a footer too — on mobile the footer stays
  above the keyboard. Cancelling, Back, the iOS swipe (mobile) and dialog close and browser
  Back (web) ask before discarding a changed new-group form: "Discard this group?" with
  **Discard** (destructive) and **Keep editing**; an unchanged form closes at once, and while
  the create request runs nothing closes the form.
- **Money.** Every amount is Geist Mono, at any size, also inside a sentence ("You paid
  $2,400.00"); only the big balance figures use Bricolage Grotesque. Amount input fields use the
  same mono face. Color marks only my own money: other people's amounts stay ink.
- **Status words.** A label that starts a line is sentence case: "Settled up", "You owe",
  "You are owed". Counts of people say "people", never "members".
- **Section labels.** One style for a label above a section on every screen: muted 14pt sentence
  case, 8dp above its content.
- **Lists.** Overview lists (Groups, Friends, Activity) sit in one card with hairline
  dividers. Ledgers of expense rows (group, friend, All expenses) and the Settle up suggestions sit
  on the page between hairline dividers, with the row content on the 20dp gutter. A list never
  puts each row in its own bordered box.
- **Empty states.** The title is a sentence that ends with a full stop.
- **No resting cards in Settings.** Every Settings screen, on web and mobile, sits on the page
  itself. A section is its label (the one section-label style), then its rows between hairline
  dividers on the page gutter (form fields are spaced by whitespace, not dividers), then
  whitespace before the next section. No section is a bordered, filled or tinted box, and no
  section header has an icon in a badge. Only floating layers (sheets, menus, dialogs, toasts),
  form controls and feedback notices (see Feedback) have a container. A row is tappable across
  its full width, and a row that only opens a screen shows a chevron. A destructive section
  (Delete account) is its label, one muted line and the destructive action, with no box around
  it; on mobile that action is a row with the destructive icon in place of the chevron.
  Exactly one hairline separates two sections, and a section label that only repeats the
  name of its tab or screen (Profile under the Profile tab) is left out, with its description.

### Landing `/` (signed out)

One screen: headline ("Split costs with the people you live and travel with."), three short
proof points (no limits, self-hostable, works with your AI agent via MCP), Google sign-in button,
and a small illustration made of a stylised receipt with balance lines (pure CSS/SVG, no stock).
Footer: one hairline row with "ChipIn. Receipt paper for shared money.", the three policy links
(privacy policy, terms of use, support) and "Self-hosted · MCP ready".

Under the Google button, a **Sign in with Apple** button, shown only when the server has Apple
sign-in on. It follows Apple's button rules rather than ChipIn's: the Apple logo, the exact words
"Sign in with Apple", black on a light page and white with a hairline border on a dark one, with
Apple's corner radius and no other branding inside the button. The mobile sign-in screen draws
the same button under the Google one: iOS opens Apple's own sheet, while Android opens the same
browser sheet as Google and keeps Apple's drawing, not ChipIn's pill.

Under the Apple button, when the server lists `email`, a hairline with a centred muted "or" on it,
then **email sign-in** in two steps on the same spot of the page. The first step is one field
labelled **Email** (`type=email`, `autocomplete=email`, placeholder "you@example.com") and a
full-width outline button **Email me a code**; Enter submits. The second step replaces it in
place: "Check your email" in bold, "We sent a code to **<address>**. It expires in 10 minutes.",
one code field labelled **Code** (`inputmode=numeric`, `autocomplete=one-time-code`, six digits,
letter-spaced monospace), a primary **Sign in**, and under it two text buttons: **Send a new code**
— disabled for 60 seconds after each send and reading "Send a new code in 0:42" meanwhile — and
**Use a different email**, which goes back to the first step with the address kept. A pasted code
keeps its digits only, and the sixth digit submits by itself. A new code sent says "We sent a new
code." under the field. A reload starts again at the first step. Wherever the provider buttons
sit with an invite (the join page signed out), the email form sits with them and sends the invite
with the code.

Errors appear under the field of the step, in place, without losing what was typed:

| Answer | Words |
| --- | --- |
| 422 `invalid_email` | "Enter a valid email address." |
| 401 `invalid_code` | "That code is not right. Check the email and try again." |
| 410 `code_expired` | "That code has expired. Send a new code." |
| 429 `too_many_attempts` | "Too many codes. Wait a few minutes and try again." |
| 503 `email_unavailable` | "We could not send the email. Try again in a moment." |
| 403 `signup_closed` | "This server is invite-only. You need an invite to create an account." |
| anything else | "Sign-in failed. Try again." |

The mobile sign-in screen draws an outline **Continue with email** button with a mail icon under
the Apple one, and no field on the screen itself. It pushes a native **Sign in with email** screen
under its own header with a back button: the **Email** field (email keyboard, email autofill,
autofocused) and a primary **Email me a code**, with the keyboard's Go key submitting. Sending
pushes the code screen: the same words as web, one code field with the number pad and iOS's
one-time-code autofill (which offers the code from Mail), autofocused, the sixth digit signing in,
**Send a new code** with the same countdown, and back returns to the address with it kept. The
same answers use the same words, and the invite the person followed goes with the code.

Under the block of provider buttons, a quiet text button **App Review sign-in**, shown only when
the server lists `review`. It is deliberately the smallest thing on the screen — muted text, no
border, no icon — because it is for App Review, not for most people. It opens the review page.

### First run (web and mobile)

A person who has not finished the flow (`needs_onboarding` on `GET /v1/me`) meets it once, and
it never blocks anything: every screen and every API call works while it is unfinished.

The introduction is the landing page on web: signed out, it carries the headline, the proof points
and the provider buttons as described above. The app has no landing page, so it shows its own
introduction as a pager of at most three pages — "Split anything", "Settle up", "Every currency" —
one line of body text each, dots under it, and **Next** (**Get started** on the last page) with
**Skip** beside it. On the app the phone's back button walks the pager back one page and leaves the
app from the first page, and iOS does not swipe the flow away; a screen reader reads only the page
in front of the person, and the dots announce "1 of 3". Settings keeps a **Show introduction** row
that plays those pages again and returns to Settings; a finished person is never sent back through
the rest of the flow.

Both clients then ask the same two questions, web at `/welcome` and mobile as a pushed stack:

- **About you** — one card with the name and default currency, filled in already, the body "The
  name on your expenses, and the currency new groups start in.", a primary **Continue** and "You
  can change these in Settings." under it. The currency starts on the phone's locale in the app
  and on the stored one on web. **Continue** saves through `PATCH /v1/me`; **Skip** finishes the
  flow without saving. A name that fails the server's rule is answered in place, with what was
  typed kept. On mobile the card also carries a **Notify me when someone adds an expense** switch
  (shown only when the phone has never been asked for notification permission, on by default;
  web has no push, so it has no switch): **Continue** asks for the system permission only when
  the switch is on, on every save including a standalone About you from the Home card, and with it off the
  app asks again later after the first action with other people. The invite path hides the switch
  and keeps its rule: the join screen asks after joining.
- **Start with something** — three choices: **Create a group** (a household, a trip, or a couple),
  **Add a friend** (someone you split costs with), and **Look around**, with no Skip. Each choice
  finishes the flow with `POST /v1/me/onboarding/complete` and opens that screen. **Look around**
  returns to the page the person asked for on web, and to Home on mobile. On mobile, finishing
  removes setup from the back stack. **Add a friend** opens the form directly on both clients.

**Skip** on the introduction pager or on **About you** finishes the flow and leaves a
**Finish setting up** card at the top of Home on both clients: "Add your name and default
currency." with a button that opens **About you** on its own (finishing it returns to Home and
removes the card) and a close button that removes the card for good. Each client records "setup
skipped" on the device for that person next to the finished record (the app's session store, web
`localStorage` keyed by user id); no API change. The card never shows for a person who finished
**About you**.

Finishing is idempotent, and a failure never traps anyone. Both clients record on the device that
this person finished, open the screen they chose at once, and send the completion without waiting.
If the call does not get through, the record stays: the app sends it again at the next start, and a
web page load sends it again once, so the flag on the server catches up. A web person the record
covers is let into `/app` and no one else is: the record names one person, it lives in an HttpOnly
cookie without a lifetime, and signing out or deleting the account clears it.

A person who followed a group invite link meets **About you** only on the app, then the join
screen — the group is why they are there, and the invite stays with the flow until that screen
opens, so an app killed on **About you** picks it up again. On web the join page stays open while
the flow is unfinished, because the link has to work before anything is filled in: joining shows the
group, and the flow opens on the next page of `/app` and returns there. The agent consent and device
pages and the App Review sign-in never ask for the flow, because they do not read the signed-in app; an
account the server creates for App Review is finished at creation, and a provider's return goes to
the page that asked for it, where the flow opens only for a person who has not finished it.

### App Review sign-in

A page of its own at `/app-review`, not a dialog on the landing page: it must survive a reload
and it is not part of the normal way in. One form with **Email** and **Password**, a primary
**Sign in**, and the line "This server has a review account for App Review. Sign in with the
email and password from App Review Information." A link back to the landing page. A server that
does not offer the review sign-in answers 404 here, so the page never advertises a way in that
the API would refuse.

Errors appear in the form, in place, without losing what was typed:

| Answer | Words |
| --- | --- |
| 401 | "Wrong email or password." |
| 429 | "Too many attempts. Try again in 15 minutes." |
| anything else | "Sign-in failed. Try again." |

Mobile draws the same form as a pushed screen from the sign-in screen, under its own header with
a back button: the **App Review sign-in** text button sits under the provider buttons, the screen
keeps the email when the password is refused, and the keyboard's Go key submits. The account it
signs in is an ordinary person afterwards: nothing in the app marks them as a review account.

### Home `/app`

- One headline sentence with the net position in my default currency: "Overall, you owe
  **$951.27**" (or "you are owed", or "You're all settled up"). Under it, one muted line:
  "You owe $1,166.52 · you're owed $215.25". Below that line, when part of the total was
  converted, a tinted strip names that part in its original currency — "Includes €40.00
  converted at today's rate" (several currencies joined by " and ") — with an info icon; the
  whole strip is a 44dp tap target showing the rate date and each converted amount, and its
  accessible name is the visible sentence. There is no "≈" glyph.
- One list of people with a non-zero balance, largest first, one row per person record — two
  people who share a name (a signed-up Noor and a name-only placeholder Noor) stay two rows, the
  placeholder's dashed avatar and its accessible name ("Noor Haddad, not signed up yet") saying
  which is which. Each row: avatar, name, one sentence per currency
  ("you owe $780.31", "owes you €127.73") and, under the amount, one muted line listing every
  source with its amount, largest first ("Sunset apartment $639.85 · Direct $60.00"; each group
  from the balance breakdown by group id, archived groups included, and Direct for non-group
  expenses). The row opens the friend page; a **Settle up** button appears on the row (on
  hover on desktop, always on mobile).
- Below the list, a muted link "Show 1 settled friend". No separate settle-up strip, no
  owe/owed columns.
- Empty state: one sentence, a **New group** button (on web **Add expense** sits beside it; on
  mobile the floating pill is that button) plus a text link to import a Splitwise CSV.

### Group `/app/groups/:id`

- Header: group name (title), member avatars + count as one quiet line, actions **Add expense**
  (primary), **Settle up**, `⋯` (Balances & totals, Settings, Copy invite link, Export CSV,
  Import CSV, Archive).
- Under the title, my position as sentences: "You owe Alex $780.31" (one line per debt
  involving me, at most 3, then "and 2 more"). If I'm settled: "You're settled up in this
  group." No balance card, no "pairwise/simplified" badge on this page.
- The page body is the expense list. A single search field sits above it, aligned right and
  compact; no category filter here.
- The expense list on the group and friend screens: when the query has data, show the data
  even if the latest refetch failed; show the section error with Retry only when the query
  failed and has no data; show the empty state only after a successful response with no rows.
  The error and the empty state never appear together. A failed next page keeps the rows and
  shows "Couldn't load more." with Retry under them, and never retries by itself.
- Right after creating a group, the group screen shows an **Invite people** card above
  **Add expense**: "Share a link so {names} can join." naming the group's placeholders, or
  "Share a link so people can join." with none, and a **Share invite link** button. It shows
  only on the visit that follows creation and goes away after a successful share or copy.
- Archiving runs at once from the group menu or Settings and shows a toast "Archived
  {name}." with an **Undo** action that unarchives; there is no confirm dialog. Delete group
  keeps its confirm dialog.
- Only an archived group can be deleted. In Settings, **Delete group** is disabled on an
  active group with the line "Archive this group before you delete it.", and on an archived
  group with an open balance with the line "Only possible when every balance is zero."
- A group that answers 404 shows "This group is not available." with a link back to Groups
  and no Retry, even when an older group response is cached.
- **Balances & totals** (`/app/groups/:id/balances`): everyone's balance, the debts list with a
  one-line note about simplified debts, and the spending charts (my share is never an invented
  amount; when some currencies had no rate, one muted line under my share names them: "Leaves
  out amounts in XYZ: no exchange rate."). Periods are named in words ("This month", "Last 3
  months", "This year", "All time"). Each currency's spend reads "Spent $412.00 (in USD)". My
  share reads "Your share $230.00", or "Your share ≈ $230.00" with "at Dec 12 rates" at the
  right when my share was converted; the ≈ and the rate date describe my share only. No tab
  bar on the group page.
- **Settings** (`/app/groups/:id/settings`): each member row carries its balance line under the
  name ("Zoe is owed €20.00.", "Settled up in this group.", "You owe $45.00."). Remove and
  Leave group stay disabled while a member's balance is open in any currency, with a "Settle up"
  link under the line. The Simplify debts card states "Fewer transfers settle the whole group.",
  then how many balances the change would change ("Changes 3 balances.") with a Preview link;
  the preview lists the debts after the change and its primary button applies the setting. When
  either preview read fails, the card shows "Couldn't load the preview." with its own retry
  instead of a count. When
  balances cannot load, the members card shows the balances section error with its own retry and
  Remove and Leave stay disabled.
- A section that fails to load replaces only itself, with its own retry ("Couldn't load
  balances.", "Couldn't load totals."); the other sections stay usable. When a section already
  shows data, a failed refresh keeps showing that data instead of the error. The empty state
  appears only after a successful response with no rows, never beside the error.
- Expense rows (shared with every list): category icon; description; muted second line "You
  paid $36.75" (plus "· Maple Street" outside a group page); on the right my effect as one
  colored amount with a small muted word above it ("You lent" / "You borrowed"); not involved →
  muted "Not involved" with no amount. The date is a muted "Nov 24" in the second line, not a
  boxed date stub. Payments: one line "You paid Alex Chen $120.00", muted icon. An itemized
  group expense with unclaimed lines adds a small accent pill "3 to claim" after the
  description. Expenses that still need your confirmation float to the top of the expense list.

### Friend `/app/friends/:id`

- Header: avatar, name, the balance as a sentence ("Alex owes you €127.73, and you owe Alex
  $780.31"), actions **Settle up** (primary) and **Add expense** (secondary, next to it;
  hidden for a deleted person). When the balance is settled in every currency, **Settle up**
  is hidden and **Add expense** is primary. Then `⋯` (Edit details for placeholders, Remove friend). When
  they owe you in at least one currency, a **Remind Alex
  about $45.00** row sits under the action buttons, with a bell icon and each amount they owe
  you joined with "and"; a settled friend has no such row.
- "Why" breakdown: up to one muted line per group/direct under the header ("Maple Street: you
  owe $780.31 · Lisbon trip: owes you €127.73"), not a card.
- The shared expense list. When the friend has more expenses than the first page shows, a
  **See all expenses** link under the list opens All expenses filtered to that person. An empty
  history offers an **Add expense** button with the same action as the header button (hidden,
  with no add description, for a deleted person).

### Friends `/app/friends`

- Group friends into **Owes you**, **You owe**, and **Settled** sections. Classify from the
  per-currency balances without netting currencies; when both directions are present, show the
  person under **Owes you** and keep each amount visible.
- Closing a changed Add friend form asks "Discard this friend?" (**Discard** destructive,
  **Keep editing**); an unchanged form closes at once. After saving, "<name> is on your list.
  Add an expense with them, or share an invite so they can sign in."

### Activity `/app/activity`

Feed grouped by day. Each item is one sentence ("Sam added **Groceries**") with a
muted "<group> · <time>" line under it (the group drops out for a direct entry) and a small
"via agent" tag when relevant. No card around the feed. (The expense history keeps the group
in its sentences, as do the member-joined and group rows, whose sentence is about the group.)

Two pills, **All** and **From others**, filter the feed (the server's `from_others` parameter);
the choice resets to **All** only when the Activity screen mounts again (on mobile, when the
Activity tab is selected again). Hiding the web tab marks the rows read, but the filter stays
when the tab is shown again. **Mark all read** sits at the right of the pills.

Opening the feed does not mark anything read. The unread rows sit under a
"New since your last visit" divider, dot at the left of each row; rows that arrive during the
visit join that block. Opening a row is not leaving: it marks that row read at once and the
rest stay new. Leaving the feed marks the loaded unread rows read (mobile: the tab stops
being selected, the app goes to the background, or unmount; web: route leave, `pagehide`, or
the tab hidden), so a return visit shows no divider for them.

Every money row carries its amount at the right, in the money font, with a small word under it:
an expense I lent or borrowed (signed, `+` lent / `-` borrowed, in the owed/owe colour), a
payment I paid or received (signed the way the cash moves), a deleted expense's total
("removed", neutral, no sign), an item claim's line amount ("claimed" / "unclaimed"), and
the word "total" (neutral, no sign) for a money row whose effect on me is zero. Expense and
payment amounts and currencies are the subject's live values while I can still access the
expense; a deleted expense, an item claim, and any row I can no longer access show the
recorded payload amount. Comments, conversions, group and member
changes carry no amount. A row opens the thing as it is now; the detail's history shows what
changed.

### Search `/app/expenses`

A field searches expense descriptions and notes (placeholder "Search expenses").
Under it, "Looking for a person?" with a **Filter by people** link opens the people filter. The
**Filters** button opens group, person, category, date range, kind and include-deleted filters.
Each active filter shows as a removable chip; a chip's × removes only that filter. **Clear search**
clears the text and keeps the filters, and **Clear filters** (in the filter sheet, beside the
chips, and in the empty state) removes every filter and keeps the text. The filtered empty state
says "No matching expenses" with "Try another search or clear the filters." and shows **Clear
search** only with search text and **Clear filters** only with a filter on. A reversed date range
shows "The To date must be on or after the From date." under the dates before any request runs.
Deleted entries carry an "In the bin" pill and a muted, struck-through amount. Export CSV lives
in a `⋯` menu next to Filters (web) / the header share action (mobile), disabled while the date
range is reversed.

### Expense detail (sheet, URL `?expense=<id>` on any app page)

Right-side sheet (full screen on mobile): category icon, description, total, date, group,
"Added by Sam on Nov 20 · edited by Alex" (one line, cut with an ellipsis), payers and each
person's share with method shown ("split by percent"), itemized lines with assignees (above the
shares while they are a claim checklist), notes, receipt preview (image inline, PDF
link), recurrence ("repeats monthly, next on Dec 20 · Stop"), comments thread with composer,
history timeline (from `/history`). On web, **Edit** is a button in the header, and Delete (with an undo
toast that calls restore) and Duplicate live in a "⋯" More actions menu beside it. On mobile all
three (Delete with its confirm) live in the "⋯" action sheet. While a delete runs the menu is locked, and the detail closes only if it
is still the one in front. A deleted expense shows its restore action in place.

**Payment detail** (web and mobile). The title names the direction: "Avery paid you" when I
received, "You paid Avery" when I paid, "Avery paid Sam" between two other people. Beside the
big amount, in the money font and the owed/lent colour, "You received $120.00" or "You paid
$120.00"; no effect line when I am neither party, and never "borrowed" or "lent" for a payment.
A card lists the sender under **From** and the recipient under **To**, with an arrow between
them, in place of Paid by and Split. Other group members see the same two people and a neutral
amount. A payment's note card is titled "Note".

**Claim lines** (itemized group expense). The lines section reads as a checklist, each row: the
line name, its amount in mono, and the people on it as small avatars, or a muted "Unclaimed".
A claim does not move the rows under a thumb: the checklist sits above the shares, each row
keeps one height whether it shows avatars or "Unclaimed", and the notice sits under the rows.
For expenses collecting confirmations, **Done claiming** returns the expense to its normal
position in your expense lists. You can confirm with zero items.
- My own toggle on each row: a checkbox labelled "I had this" (web) / the whole row is the tap
  target with a check at the left (mobile, light haptic on toggle). It claims or unclaims the line
  for me at once, optimistically, and rolls back with a toast on failure.
- "Claim for…" in a row's `⋯` menu (web) or on long-press (mobile, opens a people sheet) claims
  or unclaims for another member, such as a placeholder.
- Two stacked full-width buttons under the lines (mobile): **Claim for someone else** (primary,
  on top) opens the line list, then the people sheet for the line picked. **Claim my items**
  (outline, under it) opens a picker with one checkbox per line, pre-ticked where I already
  claim it; **Save** writes only the lines I toggled whose intended state differs from the
  confirmed state, in order, stopping at the first failure. The sheet cannot be dismissed while
  it saves, and it keeps my ticks if a line fails so a retry writes only what is left. Long-press
  stays as a shortcut. The tax line sits with the items above them.
- **Everyone** under **Claim for…** adds every current group member to that line. Each
  person can uncheck the line afterwards to opt out.
- Under the lines, while any line is unclaimed: "4 of 11 lines unclaimed · they count toward
  Sam until claimed" (Sam = the payer; "you" when I paid; "the payers" with several).
- Under the lines, sticky on mobile: "Your share so far **$24.10** incl. tax and tip", my owed
  share from the expense's `shares`. It updates from each claim's response.
- History shows "Alex claimed **Pasta**" / "Alex claimed **Pasta** for Grandma" / "unclaimed".
  The activity feed shows those sentences to the payers and to the person a line was claimed for.

### Expense editor (dialog, opened from anywhere)

The single most important interaction. Opens in under 100ms, keyboard-first. It shows the
common case and nothing else until asked.

1. **With**: chip input. Choosing a group shows one chip for the group ("Maple Street · 2
   people"), not a chip per member; individual people appear as chips only for direct
   expenses. Removing the group chip from an itemized expense that has items or tax first asks
   "Remove the group?" — "Tasting menu has 6 items and tax. Without a group the items are
   removed and it is split equally." (tax alone: "Tasting menu has tax. Without a group the
   tax is removed and it is split equally.") — with **Keep group** (primary) and **Remove items**
   (destructive), which clears the lines and the tax for good. Keep group changes nothing; with
   no items and no tax, removing needs no dialog.
   Saving a duplicate opens the new copy's detail only while the editor that started the save is
   still open; if it was cancelled during the save, the toast with Undo and View confirms it
   instead. Duplicate keeps the source open behind the editor, so Back from the copy returns to
   the source (browser Back on web, in-app Back on mobile). Prefilled from context;
   the dialog title is just "Add expense" (no subtitle).
   Adding someone creates the friend first: while that request runs the two save actions are
   unavailable, Save shows no progress of its own, Cancel stays available, and the person joins
   the list in hand, so the expense that follows includes them. A membership refusal lands on
   the With input itself, never on a chip's remove button.
2. **Description** with the guessed category icon at its left (clickable to change). No
   "guessing …" helper line.
3. **Amount** with a compact currency select. Arithmetic still works; the evaluated result appears
   inside the field's right edge only when the text is an expression. Under it is the **rate hint**:
   "Use $108.40 in USD", muted, the amount in mono. The hint names the currency switch, so
   tapping it never changes the currency silently. Its target currency is the group's
   default currency for a group expense and my default currency otherwise; for a group whose
   currency the editor does not have, no hint shows. It shows only when the
   expense currency differs from the target, the amount evaluates to more than zero, the expense is
   not itemized, and today's rate is known; while the rates load or when they fail, nothing shows
   and nothing blocks saving. The rate is the target's quote in `GET /v1/fx/rates?base=<expense
   currency>`; the amount is converted with exact decimal arithmetic and rounded half away from zero
   to the target's minor unit. Tapping the hint (a button, label "Use $108.40 in USD")
   switches the currency to the target and sets the amount to that figure, exactly as if the person
   had picked the currency and typed it; the hint then hides. The person can still correct it to
   their bank's amount. Saved expenses keep showing their `converted` figure in my default currency,
   as before.
4. One sentence: "Paid by **you**, split **equally**." Tapping a bold word opens its panel
   inline (same panels as before). The group's default split still prefills.
5. One row: date chips (**Today**, Yesterday, pick a date) and a **More** toggle. The picker chip
   reads "Pick a date" until a custom date is chosen, then it shows that date and takes the
   selected style. More reveals notes, receipt and repeat.
6. **Itemized panel**: enter names and prices for a non-repeating group expense. New lines are
   automatically unclaimed, and the saved expense shows **Unclaimed** until someone claims the
   line. Direct and repeating expenses still require an assignee on each line. Editing opens the
   panel automatically and retains each existing line's `id` and claims.
7. Footer: **Save** (primary) and a text button "Save & add another" — "Save & new" on mobile, so
   it stays on one line at the largest text size. No shortcut hint text in
   the footer (the shortcut still works; it's listed in the `?` dialog). **Save** closes the
   editor, returns to where the person came from, and shows the toast above. While a save is in
   flight the draft is frozen — the fields and the panels take no input, Save shows its progress,
   and Cancel (the X on web) stays available — so the request carries the draft that was
   submitted. Closing during a save does not cancel it: the expense still lands and its toast
   still confirms it, or its failure shows; a Save & new whose editor is gone confirms with that
   toast in place of the banner. **Save & new**
   keeps the group, the people, the split method and the chosen date, always resets the payer
   to "Paid by you" (the signed-in person as the only payer, even after a multi-payer expense),
   and shows a green success banner at the top of the fresh form ("Saved Taxi home · $40.00")
   with **Undo**, which deletes the just-added expense. Changing the split method starts the
   new method's numbers fresh; no Shares or Adjust numbers carry over from the previous method.
8. **Errors.** A server error clears as soon as the draft changes. Each error shows at its
   field — a red border on the field and the message under it with an error icon — and a
   general error with no field shows at the top of the form, not the bottom. The control the
   error is about is marked invalid for assistive tech and points at its own message there, and
   the failure is announced once while the field it belongs to takes focus. Submitting with an
   error opens that error's panel or section, scrolls to it and focuses its field — the With
   search input rather than a chip's remove button, the date input rather than Today; the
   category and the repeat choice mark and hold their own errors, never the description or the
   date. A repeating expense refuses a line nobody claimed at its repeat choice under More; a
   direct expense refuses the same line at the split. A total mismatch names its cause and size:
   "Amounts add up to $65.00, $5.00 over" or "$5.00 short".

### Settle up (dialog on web, modal on mobile)

Shows my suggestions in context (group/friend/all), with an **Other payment** action for a manual payment. The rows and that action wait for my identity, and the rows stay behind their skeleton until it arrives so none can read backwards; in a group the action also waits for the group's currency. A failed read of my identity, my friends, my groups or the balances shows one error with **Try again**, which refetches those reads and never the payment. An edit whose identity read fails says "ChipIn couldn't load your account." beside **Try again**. An edit names the read its parties come from — "ChipIn couldn't load your friends." for a direct payment, "ChipIn couldn't load this group's members." for a grouped one, with **Try again** beside the sentence — keeps the recorded parties in the pickers with the amount and note usable, and offers no choice outside them until that read returns; the friends list never stands in for a group's members, pending or failed. A group's balances row opens it with **Settle up**, named "Settle up with {name}" for assistive tech. The manual form starts without the previous suggestion's group. Pick a suggestion and the amount is prefilled (editable, partial payments allowed), with currency, date and note; clicking the row that is already picked changes nothing.

The form's first control is a two-segment switch, "I paid {name}" / "{name} paid me", with "I paid them" / "They paid me" before a person is picked. One tap flips who paid; the direction starts on the side that settles the current balance, and "I paid" when no balance settles. One picker chooses the other person whenever the personal form still needs one: a manual payment, or a payment of mine whose counterparty is being corrected. Picking a person in a new payment moves the switch to the side that settles that person's balance until I flip it myself; correcting the counterparty of a recorded payment only replaces the other person and keeps the direction it was recorded in, so an incoming payment stays incoming. A manual payment in a group also offers "Someone else paid", which replaces the switch with From and To so someone else's payment between two members can be recorded; its active label is the action back, "Back to my payment", which gives the personal counterparty and direction back, or asks for one if none was there. Direct payments stay between me and the other person. Editing a payment I am not part of keeps the same two pickers.

The switch, the pickers, the party identity, the starting direction, the balance line, the warnings and the discard snapshot come from packages/core — the draft constructors, the person and direction rules, the personal/third-party transition and `paymentForm` — so both clients cannot drift; each client commits a complete draft with its baseline in one step.

A debt here is one counterparty, one group (direct is no group) and one currency, as the settle-up endpoint returns it. The form's group and its currency are the debt's identity: a row in another group or currency is never used, even at the same amount, so nothing is borrowed and the default stays "I paid" when the form's group and currency have no debt. The balance line, its **Use** action, the overpay warning and the starting direction all read that one debt.

When that debt is known, one line with the other person's avatar names it ("Avery owes you $173.34" in the owed colour, "You owe Avery $173.34" in the owe colour), with a text action "Use $173.34" at the right that fills the amount.

One validation in packages/core returns the reason both clients show under the disabled button, with the button's accessible description on web and its accessibility hint on iOS: "Enter an amount to continue", "Pick who you paid", "Pick who paid you", and the amount errors in the same short style. When the amount is valid the button names it ("Record $200.00 payment"; "Record payment" while empty and disabled, "Save payment" when editing).

The amount field carries the currency's symbol in the money face beside what I typed ("$ 200.00"), inside the field, and the plain "0.00" placeholder while it is empty; the signed value and the amount's accessible name stay the same.

Warnings never block, both from packages/core: paying more than the settling amount shows an amber box with a warning icon ("That is $26.66 more than Avery owes", or "more than you owe Avery"); a future date shows "This date is in the future." under the date.

The other direction stays recordable. **Use** only fills the side that settles the balance, and a positive amount entered the other way shows its own amber warning that the payment grows the balance: "This payment increases what Avery owes you.", or "This payment increases what you owe Avery.". In a simplified group the warning names my side of that group rather than a pair edge the server will spread ("This payment increases what you owe in Sunday suppers."). Until a group's details load, the direction warning stays with the group instead of guessing which of those two applies ("This payment increases the balance in this group.").

After recording, the form closes at once and a toast in the app's inverse colours (dark on the light theme) with a mint check says the balance the payment leaves behind, computed in core. The scope is the payment's own: directly with one person, or inside one group. A direct or unsimplified payment names the pair ("Recorded · You owe Avery $26.66 now", "Recorded · Avery owes you $100.00 now", "Recorded · You owe Alex Chen $580.31 in Maple Street now"), where a lookup that loaded and found no row for that person and currency means the payment itself is the new balance, so a first $100 payment to Sam reads "Sam Rivera owes you $100.00 now". A simplified group names my net there, because the server spreads the money across the whole group: "Recorded · You owe $20.00 in Trip now". The scope is the payment's, never a cross-group total. When the payment settles to zero it reads "You and Avery are settled up", or "You are settled up in Trip"; when the payment is not mine, or the balances or the group did not load, it is just "Recorded". The money in it is set in the money face and the announcement says the whole sentence. Web uses its own toast, mobile the shared one.

Editing has no balance line, **Use** or overpay warning: the suggestions already count the payment being edited, so they are not the balance before it. The future date warning still shows.

Cancelling, Back, the iOS swipe (mobile) and dialog close (web) ask before discarding a changed form: "Discard this payment?" with **Discard** (destructive) and **Keep editing**. Mobile asks through the router's removal prevention, so the native sheet swipe is covered, and Discard continues the navigation that was blocked. An unchanged form closes at once. The screen is "Settle up" everywhere.

### Convert balances (web and mobile)

Every entry point says **Convert balances** (group balances; the friend menu on web and the
friend sheet on mobile). The dialog and screen title name the target: "Convert balances to USD".
Until the mobile screen knows the target it reads "Convert balances" and its button stays disabled.

The entry point shows whenever the scope holds any non-zero balance, in any currency: for a
group, any debt between members (the group's settle-up debts when it simplifies, its pairwise debts
when it does not, which is what a conversion moves, so a cycle whose nets are zero still counts);
for a friend, the direct balance (group balances are converted on the group). It does not depend on the default currency, because the person can convert into any
currency. The target picker starts on the group's currency (group) or my default currency
(friend), and the person can pick any other. One shared rule in `packages/core` decides both
cases, and currency codes compare without regard to letter case.

When every non-zero balance (for a group, every debt) in the scope is already in the picked
currency, there is nothing to convert: no preview is requested, an info notice says "These balances are already in US
dollars. Pick another currency to convert them.", and the convert button stays disabled. When the
scope opens with its balances all in the starting target, this notice is what the person sees
first, next to the picker. This state wins over any earlier preview result: no stale preview,
error or **Retry** shows beside it, and web returns to the currency step.

The preview is the confirmation step: there is no second dialog. Its heading says what will
hold the target currency ("After converting, this group holds USD"; for a friend, "After
converting, your balance with Zoe is in USD"). Under it, a tinted info callout carries one line:
"No money moves. Past expenses keep their currency. You can undo this." Totals keep showing each
currency with no label of their own; this line is the explanation.

Each leg is a card, built by one shared function in `packages/core` that returns its parts:

- A title in words from the signed-in person's view: "You owe Zoe Park", "Zoe owes you",
  "Alex Chen is owed", "You are owed". A direct leg names both people; a group leg is that
  person's net position, so no one else is named.
- Two columns, **Now** and **After converting**, with an arrow between them. Now lists every
  balance before the conversion — each converted currency, then any existing target-currency
  balance last — so the Now parts add up to After converting, which is the resulting balance.
  Each Now amount carries its own word ("owe" or "owed"), so one person can owe in one
  currency and be owed in another.
  Amounts are in the money font with no signs. On my leg they are coloured by direction
  (owe / owed); on other people's legs they are ink, and the words carry the direction. The
  rate lines name only the converted currencies.
- Under a divider, one line: "You will owe Zoe Park in US dollars instead of euros." Several
  source currencies are listed ("instead of euros and British pounds"). When the target currency is already one of the Now balances, the line ends in
  "only" instead: "You will owe Zoe Park in US dollars only." When the Now parts mix owe
  and owed, the line is neutral instead: "Your balances in Canadian dollars become one
  balance in US dollars." A leg that lands on zero keeps the phrase form: "Zoe will be
  settled up in US dollars instead of euros." On the conversion detail (history) the columns
  read Before and After instead of Now and After converting.

Under the cards, one mono line per source currency gives its rate: "1 EUR = 1.25 USD · Dec 12".
The line says "=" when it writes the rate exactly and "≈" when it rounds. A rate keeps six
significant digits, or all of its integer places when it has more, and drops trailing zeros.
The primary button is "Convert to USD", with a line under it saying the conversion is listed in
the group's activity (for a friend, in your activity with them) and can be undone there.

A failed preview shows the error. **Retry** appears only when a retry can help — a network
failure or a 5xx answer (one shared `isRetryableError` rule in `packages/core`) — and refetches
the preview; a 4xx such as a missing exchange rate shows the error alone. After converting, the
screen closes and a toast says "Balances are in USD." with **Undo** (which then shows "Conversion
undone." or the error) and **View** (which opens the same conversion detail as Activity).
**Undo conversion** also stays on the conversion detail page.

### Settings `/app/settings`

Tabs: Profile (name, default currency), Agents (see "Connected agents" below), Import & export (Splitwise CSV import per group, full
CSV export), Recurring (list schedules, stop). Leaving Profile with unsaved name or currency changes asks "Discard changes?" with **Discard** (destructive) and **Keep editing**, on web (navigating inside the app, reloading, or a full-page navigation such as following Connect) and mobile (Back, the header back and Android hardware Back while Profile is focused); an unchanged form leaves at once. Picking a currency on mobile only changes the form — a "Not saved yet" line says so until **Save changes**. Under the tabs, below a hairline, the same three
policy links as the landing footer. The import preview reads "Import preview" and "Nothing has
been imported yet.", names the group it imports into with a **Change** way back to the group
choice, shows the first three rows with a short date, the description, a "paid by" line resolved
through the current mapping ("you" only when that column maps to the signed-in person) and the
formatted amount, then "+ n more", and reads each person mapping as the CSV name, an arrow, then
"you", the member's name, or "new placeholder" with a "New" badge (the proposed name stays in
its editable field). On mobile the preview is a bottom sheet with the error and the import button
pinned at its bottom, and **Change** dismisses it and opens the group picker. The import button
counts what it imports ("Import 24 expenses and 2 payments"); an error sits directly above it
with its headline in bold and the API's recovery after it, and
success is a toast ("Imported 24 expenses and 2 payments") with **Open group**.

Under the Profile tab, a **Sign-in methods** section lists one row per provider the server offers
(spec: `auth_providers`, in that order): the provider's name, then the address it proved as a muted
line — "Hidden by Apple" for Apple's relay address, "Not connected" until it is in use — and one
outline button, **Connect** or **Disconnect**. The section says one thing above the rows: "Every way
you can sign in to this ChipIn account." The only connected method has no **Disconnect**: its row shows the provider, the address it proved, a soft green pill "Connected · your only sign-in method", then a hairline and "Connect another method before you can disconnect Google." under it. Disconnect asks first ("Disconnect Google?") and speaks of other methods only when another method is connected; then the row becomes "Not connected". A connect whose start URL resolves to anything but http or https never opens a browser: the provider's row answers "Apple sign-in is not set up on this server." Refusals are answered in place, in the words the API's keys stand for, and never as a code or a raw sentence: a disconnect refused because the list on screen is out of date, the last method in the server's newer view, keeps its row with "This is your only way to sign in. Connect another one before disconnecting it." A finished browser connect lands back on
this page with `?connect_code=`, redeems it, and says "Connected. You can sign in with it now."
above the rows; a code that belongs to another account answers "That connect belongs to another
account, so nothing changed." and one that is spent answers "That took too long, so nothing changed.
Try again." A rejected Apple credential in the app's own sheet answers "Apple did not accept that
sign-in. Try again." and leaves the session alone. The App Review person has no section at all.

Email is connected with a code rather than a browser: **Connect** on the Email row opens a small
dialog (a pushed screen on mobile) with the two steps of the sign-in form and its words, a primary
**Send code** and then **Connect**; a 409 `identity_in_use` answers "That email already signs in
to another ChipIn account." and `already_connected` refreshes the list. Success closes it and says
"Connected. You can sign in with it now." above the rows.

On mobile, the Profile group holds a **Sign-in methods** row (the offered providers joined, for
example "Google, Apple and Email"; absent for the
App Review person, whose pushed screen, if reached, says only "Sign-in methods are not available
for this account.") that opens a
pushed screen with the same list — the only-method pill and reason, no **Disconnect** on the last method, and the row error for a non-http(s) start URL — a destructive-style confirmation alert before a disconnect, and Apple's own sheet on iOS. If no browser can be opened on the phone, that provider's row says "Could not open a browser on this phone. Try again." **Sign out** and **Change server** show their progress on the busy row ("Signing out…" / "Changing server…" with a spinner) while both rows stay disabled, so neither can be submitted twice; a failure shows one error notice, the server's words or "Could not sign out. Try again." / "Could not change server. Try again." Settings ends with an **About** group above Sign out: Privacy policy,
Terms of use, Support (the support row shows the address, all three open the official site's page
in the in-app browser, never the self-hosted server in use) and the app version as a plain row.

### Notifications (mobile only)

The app first offers notifications in the first-run flow (the **Notifications** step above), and
shows the system alert there only when the person taps **Turn on notifications**. If the permission
is still unasked, the app asks once the first time the person does something with other people:
creates a group, joins one, or sends a reminder. It asks after the action succeeds and never on
launch. When the person allows it, and
at every later start while permission holds, the app registers its push token
(`PUT /v1/me/push-devices`). It removes the token before Sign out and Delete account.

Settings holds a **Notifications** row that opens a pushed screen with three switches, each with
one muted line under it:

- **Expenses** — "When an expense you're in is added, changed or deleted, or you're added to a group."
- **Payments and reminders** — "When someone pays you or reminds you to settle up."
- **Comments** — "When someone comments on an expense you're in."

A switch saves at once (`PATCH /v1/me/notification-preferences`); if the save fails it reverts
and an error notice shows above the switches. When the system permission is not granted, an amber notice above the switches says "Notifications are off for ChipIn on this phone" with "The app cannot send anything until you allow it." under it and an **Open phone settings** button that opens the app's page in the system settings. The switches stay usable and keep showing the saved choice, with "Saved. We will use these once notifications are on." under them — "Saving…" while a save is in flight. When permission was never asked, the button reads **Turn on notifications** and asks.

Tapping a push opens its `data.path`, also when the tap starts the app. A tap made while
signed out is kept through sign-in, like a pending invite, and opens once the person is
signed in and past any first run. The app icon badge is the
unread activity count: the app sets it whenever it reads that count, so leaving the feed clears
it. A push that arrives while the app is open shows as a banner and refreshes the activity
queries.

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

Report and block are quiet actions in existing menus; no new buttons on a page.

- **Where.** Expense and payment detail: **Report**, last in the `⋯` menu (web) or action sheet
  (mobile); on a deleted expense or payment the menu still opens with **Report** as its only item.
  Each comment written by someone else: a small `⋯` (web) or long-press action sheet (mobile)
  with **Report comment** and **Block {name}** (no Block when the author is a deleted person). Friend page `⋯`: **Report {name}** and
  **Block {name}** (or **Unblock {name}**); both hidden for a placeholder, a deleted person and
  me. Group `⋯`: **Report group**. Group settings: each other signed-in member row gets the same
  two person actions in its own `⋯` (web) or action sheet (mobile).
- **Report form** (web dialog, mobile form sheet): title "Report comment" / "Report expense" /
  "Report {name}" / "Report group". "Why are you reporting this?" with one choice from: Spam,
  Harassment or bullying, Hate speech, Sexual content, Violence or threats, Something else. Then
  an optional "Anything else we should know?" field (1000 characters). A muted line: "The people
  who run this ChipIn server read every report. {Name} won't know you reported this." (no name:
  "Nobody is told who reported it."). **Send report** is disabled until a reason is picked.
  Success closes the form with the toast "Report sent. Thanks for telling us." A failure keeps the
  form and the choices, with the error above the button.
- **Block confirm** (web dialog, mobile alert): "Block {name}?" and "You won't see their comments,
  and neither of you can add the other to a new group or a new direct expense. Shared groups and
  balances stay, so you can still settle up. {Name} won't be told." Buttons **Block**
  (destructive) and **Cancel**. Success toasts "Blocked {name}." with **Undo** (unblocks).
  Unblock needs no confirm and toasts "Unblocked {name}."
- **Settings → Blocked people**: web, a section under Sign-in methods in the Profile tab; mobile,
  a row in the Profile group ("Blocked people", count as the value) that opens a pushed screen.
  One row per person (avatar, name) with **Unblock**. Empty: "You haven't blocked anyone. Block
  someone from their comment or their page." Shown for everyone, the App Review person
  included.
- Comments from a blocked person are not shown, and the comment count leaves them out.
- A write refused with `person_blocked` shows "You can't add this person." in the place the error
  of that form or action already appears.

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

Under the sentences, a text field labelled "Type DELETE to confirm" and the destructive action
**Delete account**, disabled until the field reads exactly `DELETE` (case-sensitive, no trimming).
Cancel is the only other action; the dialog never submits on Enter while the field is wrong.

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

Group preview card; if signed out → sign in then return. When the group has name-only
placeholders and you are not already a member, the screen asks "Which one is you?", says
"These people are in <group>. Pick yourself to keep their expenses.", and shows a group card
(icon, name, "<n> people"; on mobile also the server host). One list card holds a radio row per
placeholder (the name, with their email or "Placeholder in this group" under it) and a last row,
"I'm not on this list", with "Join as a new person: <signed-in email or name>" under it. Nothing
is selected unless one placeholder's name matches your name exactly once; that row carries a
"Matches your name" badge. Selecting a placeholder shows an info box, "Claiming keeps their
expenses" ("You will see every expense <name> added, and their balances move to you."). The
button names the choice: "Join as <name>" for a placeholder, "Join <group>" for a new person.
Afterwards a toast confirms: "You are <name> in <group>." for a claim, "You joined <group>." for
a new person. Without placeholders the screen stays simple ("You will join as …" and
"Join <group>"). On mobile, paste and deep links both keep the invite's server. A failed preview
of a pasted link offers to edit the link; a tapped dead link keeps "Go to your groups" (the
mobile-only Edit action is recorded in mobile/README.md).

The mobile paste form (web has none; links open directly) labels its field "Invite link" with
the helper "Paste the invite link. It works whether or not you are signed in.", a Paste button
in the field's row, and a working Go key. Once the text is a valid link, an invite card shows
before continuing: on this server while signed in it fetches the invite and reads "Invite to
<group>" with "on <host>" under it; on another server it reads "Invite on <host>" with "This is
a different server. You will sign in there, and nothing is sent from this one." The button then
reads "Continue to <host>" (still through the server-switch confirmation below), or "Continue"
on this server.

### Open in the ChipIn app (web, phone browsers only)

An invite link opened in a phone browser offers the app, so a person with the app does not join
on the web by mistake. It works for every server, the official one and self-hosted ones alike.

- **Where:** the landing page when its URL has a well-formed `invite` token (letters, digits, `-`
  and `_`; a signed-out visitor to `/join/:token` lands there, and the page does not ask the
  server whether the invite still works), and the join page once the invite has loaded as valid.
  Nowhere else.
- **Who sees it:** only phone and tablet browsers: iPhone, iPad (including iPadOS, which reports a
  Mac user agent but has touch) and Android. Desktop never sees it. The browser decides this
  after the page loads, so the server-rendered page has no card and nothing flashes on desktop.
- **What:** one small card above the sign-in buttons (landing) or above the group card (join):
  the line "Have the ChipIn app?" and a primary button **Open in the ChipIn app**. On iPhone and
  iPad, a muted link under it, **Get ChipIn on the App Store**, opens
  `https://apps.apple.com/app/id6842276306`. Android has no store link until the Android release.
  The web join flow under the card stays exactly as it is.
- **The link:** `chipin://join/<token>?server=<origin>`, where `<origin>` is the page's own
  origin (`window.location.origin`), URL-encoded. The web app knows no other address for itself.
- **No app installed:** iOS Safari shows its own "cannot open the page" alert, and the person
  stays on the page with the store link and the web flow.

The join page's title is "Join a group on ChipIn". The landing page and the join page also carry
Apple's Smart App Banner,
`<meta name="apple-itunes-app" content="app-id=6842276306">`, with no `app-argument`. Safari
shows it only once the app is live on the App Store, and the card above carries the invite.

### Invite from another server (mobile)

The app reads `server` on a `chipin://join/<token>` link and compares its origin, normalized the
same way as the connect screen's field, with the server the app uses.

- **No `server`, the same server, or a `server` value that is not a valid address:** the link
  behaves as it does without the parameter (join screen when signed in; kept invite and sign-in
  when signed out).
- **Another server, or no server chosen yet:** a confirmation screen, reachable whether or not the
  app is signed in. Title "Join a group on <host>?". Body when signed in elsewhere: "This invite is
  for a group on <host>. You will sign out of <current host> and sign in there." Body when no
  server is chosen or signed out: "This invite is for a group on <host>. You will sign in there."
  Primary **Continue**, secondary **Cancel**. Nothing is sent to the new server before
  **Continue**.
- **Continue** first runs the connect screen's `GET <origin>/v1/server` check on `<host>`. A
  failed check shows that outcome's connect-screen sentence on the confirmation screen and changes
  nothing. Only after the check passes does the app sign out of the current server the way
  **Change server** does (push device removed, session ended) and connect to `<host>` with the
  invite kept, so the sign-in screen follows and the join screen opens after sign-in.
- **Cancel** closes the screen and leaves the app where it was.
- Release builds refuse a plain `http://` server here exactly as the connect screen does.

### Connected agents (Settings → Agents, web and mobile)

- **Connect an agent**: the MCP endpoint `https://<host>/mcp` with a copy button, and copy-paste
  snippets for Claude Code (`claude mcp add --transport http chipin https://<host>/mcp`), Claude
  Desktop and Cursor. No key, token or header appears in any snippet: the agent opens the sign-in
  itself. One line under them: "Agents without a browser show a code. Enter it under **Approve a
  device**." plus a link to `/auth.md` for agent authors.
- **Approve a device**: a section with a button. Web labels it **Open device approval** and opens
  `/device`; mobile labels it **Approve a device** and opens a native sheet (below).
- **Connected agents**: one row per connection (spec: `GET /v1/oauth/connections`): the client
  name, its host as a muted line, "Can read" or "Can read and change", "Connected <date>" and
  "Last used <relative time>" (relative under a week, then a date; or "Not used yet"), and
  **Disconnect**, which confirms ("<name> loses access at once.") and removes the row. Empty
  state: "No agents connected yet."

On mobile the tab is a stack screen "Agents" in Settings with the same three sections, built from
native rows; the copy buttons copy, and a share action shares the endpoint.

### Agent consent `/authorize` (web only)

Reached from `GET /oauth2/authorize`. Signed out → sign in, then return to the same request. A
centred card: the client name large, its host muted under it with "Not verified by ChipIn", then
"wants to use your ChipIn account" and the access list ("See your groups, friends, expenses and
balances" for `api.read`; "Add and change expenses, payments and groups" for `api.write`), the
signed-in email ("Signed in as …"), and **Allow** (primary) / **Deny**. Either button disables both
and navigates to the returned `redirect_to`. `?error=…` or a missing or expired request shows a
plain explanation ("This sign-in link has expired. Start again from your agent.") with no buttons
except a link to the app. Mobile never shows consent: the agent's browser opens the web page.

### Approve a device `/device` (web) and sheet (mobile)

A code field (`XXXX-XXXX`, uppercase, the dash inserted as you type, prefilled from `?user_code=`)
and **Continue**. Then the same card as consent (client name, host, "Not verified by ChipIn",
access list) with **Allow** / **Deny**, then a result: "<name> is connected. You can go back to
it." or "Access denied." A wrong or expired code shows "That code is wrong or expired. Check
the code your agent shows." under the field. Web: signed out → sign in, then return with the code.
Mobile: a sheet from Settings → Agents with the same steps, the code field with a keyboard that
types capitals, and a **Scan QR code** action that reads a `…/device?user_code=…` URL with the
camera and fills the code.

## Connect screen (mobile)

The app opens here while it has no server. It is the only screen that talks to a server the
person has not chosen yet, and it contacts nothing until they tap **Continue** or **Connect**.

- **Store and preview builds** ship with the official server. The screen shows its host and one
  primary **Continue**, with a secondary **Use my own server** link that reveals the address
  field. The official server is never probed at launch: if it is down, the person gets the
  unavailable sentence below with a **Retry**, not an empty field that suggests they must
  self-host.
- **Development builds** have no default and open on the empty address field. On the own-server
  form, Android **Back** returns to the server choice and keeps the typed address instead of
  closing the app. **Change server** on the sign-in screen asks first when a pending invite
  exists — "Change server?" / "The group invite you opened will be dropped." with **Cancel**
  and **Change server** — and runs at once otherwise.
- The field takes what people paste: `chipin.example.com` becomes `https://chipin.example.com`,
  and a URL to a page on the server keeps only the origin. The origin is the remembered server,
  it is what Settings shows, and **Change server** in Settings comes back through this screen and
  this check.
- **Release builds** refuse a plain `http://` address whose host is not `localhost`,
  `127.0.0.1`, `10.0.2.2` or a `.local` name: "Use an https:// address. Plain http is allowed
  only for servers on this device." Development builds keep the unencrypted-traffic warning.
- **Continue / Connect** asks `GET <origin>/v1/server` and only then starts the sign-in hand-off.
  One sentence per outcome:
  - the official server does not answer, or answers 5xx (a deploy behind its proxy): "ChipIn
    is unavailable right now. Try again." with **Retry**, and the address field stays hidden;
  - another server does not answer, or answers 5xx: "Could not reach this server. Check the
    address and try again.";
  - any other non-200 answer, a body that is not JSON, or `service` that is not `chipin`: "This
    address is not a ChipIn server.";
  - `api_version` older than the app's minimum: "This server runs an older ChipIn version. Ask
    its owner to update it.";
  - success: the server is remembered and the sign-in screen opens.
- An invite-only server (`signup_mode` `invited`) says so once on the sign-in screen: "This
  server is invite-only. You need an invite to create an account." Existing accounts still sign
  in.

## Interaction rules

- Every mutation shows a toast; destructive ones offer **Undo** where an inverse exists.
- Optimistic updates only for comments and marking read; everything else waits for the server
  and invalidates queries (balances, group, activity) after success.
- Keyboard: `N` add expense, `S` settle up (in context), `/` focus search, `G then D/A/E`
  navigate, `Esc` closes layers. Show shortcuts in a `?` dialog.
- Loading states use skeletons shaped like the content; no spinners for page loads.
- Empty states always offer the next action.
- All money rendered by one `<Money>` component (`amount_minor`, `currency`, optional `tone`)
  using `Intl.NumberFormat` with the currency's minor exponent.
- Accessible: real buttons and labels, focus visible, color never the only signal,
  44px touch targets on mobile.
