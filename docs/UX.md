# ChipIn experience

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
- On web, use 150ms ease-out for hover and sheet entry and keep numbers static. Mobile sheets meet the bottom edge, enter in 250ms eased out and leave in 200ms eased in, with a fading backdrop. Respect reduced motion on both clients. Remove travel on entry and exit, including browser Filters, detail and confirmation layers, and preserve focus management. Use a fade for reduced-motion mobile sheets.
- Use a receipt-style date stub with the abbreviated month over the day in lists.

## Simplicity rules

These rules win over anything below when they conflict.

1. Say each fact once per screen.
2. Use sentences for status and reserve small uppercase labels for month and balance section headers.
3. Use one level of containers and separate sections with whitespace and hairlines.
4. Keep one primary action visible and put secondary actions behind a menu or More.
5. Show the common case first and keep advanced options collapsed.
6. Give people one short line of help where a choice requires it.
7. Reserve color for money I owe or am owed and use ink or muted ink elsewhere. Omit status dots.

## Layout

At 1024px and up, use a 248px sidebar and a single content column up to 880px wide.

On narrow web layouts, let amount columns and labels wrap. Keep keyboard focus clear of sticky headers and fixed navigation, including at zoom, and give the account button a 44px target.

On tablets, center the phone layout in a 640dp column and cluster the tabs beneath it.

Mobile conventions, applied on every screen:

- **Dates.** Use Today and Yesterday in place of dates, and use calendar dates for earlier days.
- **List rows.** Keep group and friend names whole. Move the balance below the name when the two cannot fit side by side.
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
Lead with **Check your email**, show the address and ten-minute expiry, and keep address correction and resend near the code. Show the m:ss cooldown as status and make Resend actionable when the wait ends. After a sign-in code error, focus and select the retained code for replacement. On web, keep timer updates out of live announcements.

On mobile, use pushed, autofocus-enabled screens with address and one-time-code autofill, the appropriate keyboards, and Back to the retained address.

Both clients show each provider only when the server offers it.

The App Review reviewer signs in through the email form with the review address and the fixed code
from App Review Information; nothing on the screen points to it.

### First run (web and mobile)

Keep every screen and API call available while First Run is unfinished. Use a clear placeholder for an empty name field and explain what happens if it stays empty.

Separate **Look around** from the creation choices and their time estimate. It opens Home on mobile. On web, label its destination as Home or the page the person was returning to.

On mobile, use an introduction pager of at most three pages with accessible page indicators and only the visible page exposed to screen readers. Back moves one page at a time and exits from page one. Disable the iOS swipe and let Settings replay the introduction without restarting setup.

On mobile, default currency from the phone locale, offer the notification switch only before the first permission request and outside the invite path, and clear setup from the back stack on finish.

On both clients, keep setup dismissal per person on the device. The Home card can reopen About you independently and disappears permanently on dismissal or completion.

Keep completion idempotent and person-scoped, and retry a failed completion at the next mobile launch.

On mobile, preserve the invite through About you and restore it after an app restart before opening the join screen.

### Balance lists on Home, Groups and Friends

- Use the original nonzero amounts to decide direction, even when the estimated net rounds to zero. Align balances to the trailing edge, including stacked amounts. On Home and Friends, keep the smaller original-currency breakdown under the name when the name and estimate share a line. Let names, labels and amounts move to their own lines as space shrinks or text grows.
- For a single direction show one amount prominently. Prefix a converted estimate with ≈ and put the original amounts below it, joined with +. Without a quote, show only the original amounts. Keep a single exact amount unqualified.
- For mixed balances show **You are owed** and **You owe** on separate lines with the original amounts. Put **Estimated net** and its direction below them when available. A zero estimate is neutral and does not mean settled.
- Share the most frequent quote date and show exceptions beside their estimates. When dates tie, label each estimate individually. Keep directions, currencies and estimate status accessible without relying on color. Use server amounts and existing rate details.
- In Groups, give the group name and member count room above multi-currency balances. Keep simple balances beside the name when space allows. Retain the archived state.

### Home `/app`

- Render the net position in the headline. Label a converted headline as an estimate visually and for screen readers, show the quote date, and keep the original currency amounts available. Leave a single unconverted currency unqualified. On mobile, expose rate details through a 44dp action.
- Show the headline once. Group people by direction, including a separate Mixed balances section. Keep each section sorted largest first and preserve distinct rows and accessible placeholder identification for same-name people. Each row opens friend detail, where the source breakdown and Settle up action belong. Omit payment shortcuts from Home rows.
- In narrow browsers, reserve space for Add expense in the bottom navigation so ledger amounts stay readable as text grows.
- On mobile, reserve room for Add expense above the tabs so balance rows stay clear.
- Let people reveal settled friends and offer group creation, expense entry and Splitwise import in the empty state.

### Group `/app/groups/:id`

- Preserve the group expense list through pagination errors, distinguish unavailable groups from retryable errors, and provide the archive Undo and deletion guard. For a 404, show “This group is not available.” with a link to Groups.
- Show the sharing card only on the first visit after creating a group and dismiss it after a successful share or copy. For placeholders, use “Share a link so {names} can join.”
- On mobile, show debts and spending in Balances & totals and keep member balances, simplify preview and removal guards in Settings.
- Failed refreshes keep cached section data visible. Keep the archived label visible when the name truncates, and link to balances from the archive-first, zero-balance deletion guard.
- Preview changes to suggested payments before turning Simplify debts on or off. Show the impact and explain that net balances stay the same. Apply only after explicit confirmation. Cancel keeps the previous setting.
- Label spending, shares, categories and monthly figures with their currencies. Date estimated shares and let people expand months with zero activity.
- Name the placeholder action in member search and explain that the person can join later.
- Expenses that still need your confirmation float to the top of the expense list.

### Friend `/app/friends/:id`

- Group original amounts by direction and show each group or direct source once. Scope reminder copy and eligibility to amounts the friend owes. Keep Settle up visually distinct, with a 48dp target on Android.
- When a friend's history spans multiple pages, open All expenses filtered to that person.

### Friends `/app/friends`

Group compact rows under They owe you, You owe, Mixed balances and Settled as applicable. Offer a separate email disclosure when an address exists. Keep the friend detail route directly accessible and preserve identifying information for duplicate names.

Use the same grouping of original nonzero currency balances for the Friends sections and directional balance rows. A friend with both directions appears once under **Mixed balances**. Show both directions in their original currencies and label the dated estimated net separately when available.

Ask before discarding a changed Add friend form. Close an unchanged form immediately. The save notice reads “<name> is on your list. Add an expense with them, or share an invite so they can sign in.”

### Activity `/app/activity`

Label money rows by their personal effect or event type. Use signed lent, borrowed, sent and received amounts. Show neutral unsigned totals for removed and zero-effect rows, and a line amount for claims. Use live subject amounts while accessible and recorded amounts for deletions, claims and inaccessible subjects. Give payment and expense activity distinct cues alongside written directions. In the browser feed, use the event and its personal effect for direction, amount and attribution. Show the sender and recipient together with the amount in payment detail. On a failed read, keep the active filter and same-filter cached rows, and provide Retry. Reserve empty states for successful reads.

### Search `/app/expenses`

Each chip removes only its own filter. Keep a reversed date draft editable, retain the last valid results and applied filters, disable export, and offer **Edit dates**. On web, link the error to To date and focus the affected field. On mobile, announce the error and reopen the affected picker with **Edit dates**. Name conversions in a conversion-only empty result and offer **Clear filters**.

On narrow web layouts, put **Add expense** beside **Filters** and use that entry point in place of the floating action. Mobile uses a native filter sheet, offers **Add expense** in the empty ledger, and exports CSV from the header share action.

### Expense detail (sheet, URL `?expense=<id>` on any app page)

Show the group or Direct and a short expense date. Use the full width for a converted expense card with **Estimated in** and the currency, **Your share** first and **Expense total** second, followed by one rate date. Stack the amounts when needed.

Web opens expense detail as a URL-addressable sheet without leaving the current page. Mobile opens full-screen detail and puts edit, duplicate and confirmed deletion in the action sheet. Lock that menu during deletion and close only the detail that initiated it. On web, retain loaded expense or conversion content through close and edit transitions, and show a new selection immediately.

Show sender and recipient under **From** and **To** with an arrow between them. Keep the amount neutral for other group members. Label estimated shares with the quote date and label the expense or payment date separately.

On mobile, offer **Share receipt** on expense detail and in the full-screen image viewer. Keep the viewer open when the system share chooser is dismissed.

From Activity, bring the matching visible comment into view when it can be identified uniquely from the current feed, and go to the Comments heading otherwise. Keep comment text out of the link. Keep a jump action and clear the target on dismissal. On mobile, let people scroll away from a focused comment without closing the keyboard. When they resume editing, scroll the draft and Send back above the keyboard only if either is out of view.

Put the claim checklist above shares and give each toggle and **Claim for** action an item-specific label. Save each choice as it is made, lock only the line being saved, and show **Saved** beside the share so far. Do not add a submit step. While the claim reminder is on, offer a quiet **None of these are mine**, or **Nothing else is mine** once a line is theirs. After the first answer, say how to change it; after the second, the checklist hint already does. Show unsaved choices over the last confirmed expense, so a refresh never undoes them. Put a line back and explain the error when a save fails. Under the tax, tip and fees total, say that it is for the whole bill and split in proportion to each person’s items. Mobile offers full-row toggles, a long-press shortcut and an explicit person picker.

### Expense editor (web dialog, mobile screen)

Open the editor in under 100ms, keyboard-first, with the common fields visible and advanced choices collapsed.

1. Both clients show one chip for a group and person chips for direct expenses. Confirm before removing a group with itemized lines or tax, and return to the original detail when leaving a duplicate draft. Show that the duplicate starts with Today and offer the source date when it differs.
2. Keep category beside description, the evaluated amount inside the amount field, and payer and split controls inline. Show an optional, explicit rate switch when a usable quote is available and put notes, receipt and recurrence under More.
3. On mobile, keep the save actions on one line at the largest text size and allow the editor to close while a frozen draft saves.
4. Place errors at their fields or at the top for general errors. Expand the relevant panel, focus the invalid control and announce its error once. Keep payer and split feedback near Save and above the mobile keyboard. Distinguish adjustment inputs from computed shares.
5. Show preview shares only when they match the current draft. Keep amount slots in place and announce that shares are updating. Save from the current draft. Give payer, split and rate separate actions and announce an applied rate.
6. For a selected PDF, show the filename, type, View and Replace. Offer an open-file fallback when an image fails. On mobile, keep Retake photo, Photos and File available where applicable.

### Settle up (dialog on web, modal on mobile)

Show suggestions in group, friend or overall context and offer **Other payment**. Start a manual payment without carrying over a previous suggestion’s group. Wait for identity and the required context before offering choices. Failed setup reads offer a retry of those reads. When editing, retain the recorded parties and editable amount and note while the relevant friends or group members reload.

Prefill the selected suggestion and allow a partial payment. Keep the direction switch explicit and space the **Use** action from the balance amount. Keep amount, sender, recipient and group or direct scope visible at confirmation, including after scrolling. For a new manual personal payment, preview the resulting balance when calculable in that currency and scope. An edit omits the starting balance, Use shortcut and overpayment warning because the ledger already includes that payment.

Show the shared validation reason beside the disabled action and associate it for assistive technology. Name the amount in the Record payment action when valid and use Save payment when editing. Keep future-date and overpayment warnings advisory. Guard dismissal and in-app navigation for a changed draft, including Back and native swipe, and use the browser prompt for web page exit or reload. **Keep editing** preserves the draft and **Discard** resumes the blocked action. While saving, keep the form open, block dismissal and in-app navigation, and prevent duplicate submissions.

After recording, announce the remaining balance for the payment’s own currency and scope when available. Direct and unsimplified group receipts describe the pair, and simplified groups show the viewer’s resulting group net. A third-party receipt names both parties and the recorded amount, with **View payment** when the record is available. Fall back to a simple recorded notice when the required details are unavailable. Use shared rules for projections and receipts.

### Convert balances (web and mobile)

Name **Convert direct balances** in friend actions and offer **Convert balances** from group balances. Preview original balances, the target result and quote dates before confirming. Explain that the group’s outstanding balances move into the target currency. Explain when another currency can help or when rates may be available later.

Keep the selected target after failure. For an unsent write or a definite rejection such as unavailable rates, explain that it was unsaved and offer a fresh preview. An uncertain outcome requires checking the ledger. After the person acknowledges the check, refresh the affected balances and fetch a fresh preview if conversion is still possible. Require separate confirmation for any further write. Block writes if recovery storage is unavailable.

Store recovery by account and affected group or direct balance. Web uses the tab's session storage across reloads. Mobile uses SecureStore scoped to the server, signed-in person and affected balance so recovery survives an app restart.

Name the affected group or direct friend balance in the success notice and Undo confirmation. Keep **Undo** reachable from conversion detail after the notice is dismissed and offer **Restore** for an undone conversion. Mark it **Undone** beside the heading. Detail shows historical **Original amounts** and **Converted amount**, including after Restore. The preview describes the proposed change. Keep the toast’s hit area through exit.

Mobile confirms in the native preview and offers **Undo** and **View conversion** on success. View conversion opens the pushed detail, which also remains reachable from the ledger.

### Settings `/app/settings`

On narrow web, use labelled wrapping Settings navigation so every destination remains visible at 320px with 200% text. Wrap long values and legal prose while preserving the copied values. Mobile retains its native stack.

Show a circular photo in the profile editor with actions to choose,
replace or remove it. Save photo changes immediately and independently
of unsaved name and currency edits. Keep the previous photo on failure.
Use initials when a photo is missing or cannot load.

On iPhone, use native tabs with the system appearance and an unread
Activity badge. Keep the five destinations and the settings route.
Label the last tab Account on mobile and show the member's circular
photo when available, with a person icon as fallback. Android keeps
its existing tab navigator. The web shows the photo in the account menu.
Use one stable photo status area. If a photo saves but the profile cannot refresh, keep that status visible and offer to retry the refresh without repeating the upload or removal.

Name the provider in Connect and Disconnect actions and protect the last connected method. On web, allow labels and addresses to wrap.

On mobile, guard unsaved Profile changes on Back, keep picked currency pending until Save changes, and use a pushed Sign-in methods screen with last-method protection and row-local provider errors.

Keep the import preview’s current mapping visible alongside editable placeholder names and resolve “paid by” using that mapping. Summarize matches and new placeholders before confirming. Promote **Choose corrected CSV** after a file rejection, suppress unchanged invalid submissions, and allow corrected mappings and transient retries. On web, when a rejection gives no correction, suggest choosing a corrected CSV for preview and also offer changing the people mapping for import. Keep the imported count and **Open group** inline after success. On mobile, pin the mapping summary, import action and errors to the sheet footer.

Confirm before stopping a recurring expense. Name the schedule, include the amount and next date when available, explain that past expenses stay, and offer Cancel and one destructive action. Keep the selected provider, agent or schedule visible through browser confirmation exit.

### Notifications (mobile only)

If notification permission is still unasked, ask once after the first successful group creation,
join, or reminder. Never ask at launch.

Keep category choices when device permission is off and expose each descriptive category row as one named switch. On Android, open the app's notification settings when supported. If the handoff opens App info, tell the person to tap Notifications.

### Policy and support `/privacy`, `/terms`, `/support`

Public pages: no sign-in, rendered on the server, and the BFF does not proxy them to the API. One
readable column (max 46rem), body text at 0.95rem with roomy leading, Bricolage Grotesque headings,
"Last updated: December 12, 2026" under the title, and short sections separated by whitespace —
no cards, no boxes, no explanatory hero. The ChipIn wordmark at the top links back to `/`; the
footer carries the support address and the same three links. Light and dark follow the system
theme. Terms name Email, Apple and Google as offered by the server and link to sign-in options. `/support` is the store's support URL: the email, GitHub issues and a short FAQ (what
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

Give the web report dialog and native report sheet a visible **Cancel** action. Confirm before dismissing a selected reason or typed details, including with Android Back. Keep the draft on failure and show the error inline. Keep the form open during submission and prevent duplicate sends.

Show **Blocked people** in Settings for every account, including the App Review account.

### Delete account (Settings, web and mobile)

Settings ends with a **Delete account** section, below everything else and away from the everyday
controls: one muted line ("Delete your account and sign out everywhere.") and a destructive
**Delete account** button (mobile: a destructive Settings row that opens a native screen).

The button opens a confirmation dialog (mobile: a native sheet/screen) titled "Delete account?".
Group the consequences into what is removed and what stays for others. Use plain sentences:

- "Your name, email and photo are removed. Everything you shared stays: groups, expenses, payments
  and comments keep their history, and the people you shared them with keep the same balances."
- "You stay in shared groups as **Deleted user**. Someone you owe can still record a payment to
  settle up."
- "Groups nobody else ever shared are deleted with their expenses. Your connected agents
  and recurring expenses are removed, and you are signed out everywhere."
- "You cannot undo this. You can sign up again later with the same account, and you start
  fresh."

Place the permanent warning beside the confirmation field. Keep Cancel as the only other action. Treat surrounding whitespace as invalid and prevent Enter from submitting an invalid confirmation.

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

- Preselect a placeholder only for a unique exact name match. Explain which identity and balances the person takes on when joining as that person. Keep first-join success visible through navigation. On phone browsers, make continuing in the browser primary and opening the app secondary. On mobile, keep the invite server across paste and deep links, and let a failed pasted preview return to editing.
- On mobile, wait for actionable input before showing errors or requesting a preview. Preview a valid pasted invite before continuing, fetch group details only on the signed-in current server and confirm before switching servers. Keep the helper “Paste the invite link. It works whether or not you are signed in.” and the cross-server preview “This is a different server. You will sign in there, and nothing is sent from this one.”

### Open in the ChipIn app (web, phone browsers only)

On the landing page, show the sample receipt’s opposite directions in words and colors and label its outstanding net accurately. Offer the app for a well-formed invite token. Link to the App Store on iOS and make the app link carry the page's own origin.
Add a Play Store link only once the Android app is available there.

### Invite from another server (mobile)

Normalize the invite's server like a connect address. For another server or a first connection, show the destination and any sign-out consequence, wait for confirmation before contacting it, and verify it before signing out or switching. Preserve the invite through sign-in, leave the current state on Cancel or failure, and apply the connect screen's HTTP policy.

### Connected agents (Settings → Agents, web and mobile)

Show connection scopes, connection and last-used dates, and the empty-state title “No agents connected yet.” Use native rows and share the endpoint on mobile.

The Claude Code copy template is `claude mcp add --transport http chipin https://<host>/mcp`.

### Approve a device `/device` (web) and sheet (mobile)

Place unverified-client and approval guidance alongside permissions and keep Deny and Approve distinct.

Keep autocorrect off for the device code. On web, also turn off spell-check.

On mobile, present device approval in a native sheet with a capitalizing keyboard and a camera action that fills the code from an approval QR link.

## Connect screen (mobile)

On first launch, offer the official server in store and preview builds and an empty address in development. Wait for the person to act before probing. Keep validation beside the address, distinguish the unencrypted connection warning and keep Retry reachable above the keyboard. Preserve the entered address on Android Back and confirm before dropping an invite when changing servers.

Normalize pasted addresses to their origin and verify the server at `GET <origin>/v1/server` before remembering it and starting sign-in. In release builds allow plain HTTP only for local hosts. Distinguish unreachable, invalid and outdated servers, offer Retry for the official server, and explain invite-only signup once. Classify network and
5xx failures as unreachable, non-200 responses and invalid ChipIn metadata as invalid, and
versions below the supported minimum as outdated.

## Interaction rules

- Apply toast feedback and available destructive Undo across mutations on both clients.
- Wait for server confirmation and invalidate affected queries after success. Use optimistic updates only
  for comments, marking read, and per-person item claims and unclaims.
- Support `G` then `D`, `A`, or `E` for navigation. Escape closes the active layer.
- Show content-shaped skeletons and omit spinners during initial page-content loads.
- Point empty states to a useful next action when one exists. It may already be on the screen.
- Use the platform's `Money` component for ordinary amounts and the shared currency formatter
  for inline text or inputs.
- Use semantic buttons, associated labels, visible focus and signals beyond color. Preserve readable layouts with larger text and in dark mode. Keep touched targets at least 44px on web and 44dp on mobile.
