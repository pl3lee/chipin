# ChipIn

ChipIn records who paid for shared costs and who owes whom, for friends, households and trips.
It is self-hostable, and agents operate it through MCP as well as people through the web app.

## Language

`packages/core/src/copy-terms.test.ts` checks UI copy only. Lines marked (prose only) guide code and docs.
Keep each `_Avoid_` list on one line.

**Person**:
Anyone who can take part in an expense. A person is a **Member** (signed in at least once) or a
**Placeholder** (added by name or email, has not signed in yet).
_Avoid_: user (in UI copy), contact

**First Run**:
The introduction a person meets once, until they finish or skip it: how ChipIn splits costs, the
name and default currency on their expenses, and a first group, friend or look around. It is
local to each client (the web app's landing page is its introduction), it never blocks an API
call, and a person who leaves it early meets it again on the next launch.
_Avoid_: onboarding wizard, tutorial, welcome tour

**Sign-in Provider**:
The account a person proves who they are with: Google, Apple, or an email address proved with a
**Sign-in Code**.
A server offers the providers it has credentials for, and an identity is keyed by the provider's
own subject.
_Avoid_: login method, OAuth flow (in UI copy)

**Sign-in Method**:
One provider a person signs in with, and the address that provider proved: what Settings lists as
Google, Apple or Email, connected or ready to connect. A person adds a method from Settings to the account
they are already signed in to, which adds the identity and nothing else: it never claims a
placeholder, creates a person, merges two people or changes the name and email on the account.
_Avoid_: linked account, OAuth connection, login method

**Sign-in Code**:
The six-digit code the server mails to an address so a person can prove they read that mailbox.
Typing it back signs them in, or adds Email as a sign-in method from Settings. A code lives ten
minutes and works once. A server offers email sign-in only when it has SMTP settings.
_Avoid_: OTP, magic code, one-time password, verification code (in UI copy)

**Review Account**:
The one person an App Review reviewer signs in to, so they can open the app without Google, Apple
or a mailbox. They use email sign-in with the server's review address and its fixed six-digit code;
no mail is sent. Its identity is `(review, app-review)`: the code signs in that one person and never
claims a placeholder by email. The email sign-in routes reserve the review address for it, and a
Google or Apple sign-in with the same address finds its own person. It is not a sign-in provider and never appears in `auth_providers`.
_Avoid_: test user, demo account, admin account

**Placeholder**:
A person added by someone else before they signed in. Signing in under the placeholder's email
claims it. A name-only placeholder in a group can be claimed through the
group's invite link ("I am Grandma"). Claiming keeps every expense and balance.
_Avoid_: ghost, guest, dummy user

**Invite-Only Server**:
A self-hosted ChipIn server that only lets in people it already knows: an existing account, a
placeholder someone added by that email, someone who followed a group invite link, or an email on
the server's allow list. The alternative is an open server, where anyone who signs in gets an account.
_Avoid_: private instance, closed beta

**Deleted Person**:
A person who deleted their account. The person row and every record that names them stay, so other
people's balances and history stay correct, but the row keeps no identity: the name reads "Deleted
user", and the email, avatar and sign-in identity are gone. A deleted person cannot be added to a new
expense or group, invited or befriended, and cannot sign in; the same account that signs up again
becomes a new person.
_Avoid_: removed user, anonymized account, tombstone

**Friend**:
A person you share a group or an expense with, or added directly. Friendship is symmetric and
created automatically when two people share a group or a live expense or payment (as payer,
participant or claimer), and again on any later such write after one removed the other.

**Group**:
A named set of people who share costs: a home, a trip, a couple, or other. It has a default
currency, a default split, an invite link, and a simplify-debts switch.

**Expense**:
A cost that one or more **Payers** paid and one or more **Participants** owe. It has a total, a
currency, a date, a category, a split method and optional itemized lines, notes, receipt,
comments and recurrence. An expense outside any group is a **Direct Expense** between friends.

**Payment**:
Money one person sent another to settle up. Stored as a ledger entry of kind `payment`. It moves
both balances toward zero.
_Avoid_: settlement transaction, transfer record

**Converted Amount**:
A balance or expense figure restated in one currency with the latest cached FX rates. It is
approximate, uses the rates of the quote date it reports, and is left out when rates are
unavailable.

**Currency Conversion**:
A recorded action that moves every balance in a group, or the direct balance with one friend, into
a single currency at the FX rates of the day. Every old currency's net becomes zero and each person
holds the converted value in the target currency. Its ledger legs move balances the way a payment
does, so a conversion is never spending, and it can be undone.
_Avoid_: exchange, FX payment, currency swap

**Split Method**:
How the total is divided among participants: `equal`, `exact` (amounts), `percent`, `shares`
(weights), `adjustment` (equal plus or minus per-person amounts), `itemized` (lines assigned to
people, with tax/tip/fees in **Extras** spread proportionally).

**Item Claim**:
A person taking a line of an itemized group expense as theirs ("I had this"). A line can be
saved with nobody on it, and is then **unclaimed**: the payers carry it until someone claims it,
so balances are always complete. Several people who claim one line share it equally. Any member
who can see the expense can claim or unclaim a line for themselves or for another member, such as
a placeholder.
_Avoid_: claim (alone; that word means a placeholder claim), assign, pick (prose only)

**Claim Reminder**:
What keeps an expense that collects item claims at the top of a person's expense lists. It ends
when the person claims a line themselves, says that none of the lines are theirs, or when every
line is claimed. A claim someone else makes for them does not end it. It has no effect on the
expense or on other people's reminders.

**Net Balance**:
For one person in one scope (a group, a friend, everything) and one currency: what they paid
minus what they owe. Positive means they are owed money.

**Debt**:
A directed amount "A owes B" in one currency. Group debts are **simplified** (fewest transfers)
when the group's simplify-debts switch is on, otherwise derived pairwise from each expense.

**Balance Explanation**:
The breakdown of a balance with a friend into groups and the entries that produced it, so a person
can answer "why do I owe this?".

**Settle-Up Suggestion**:
A debt presented as a one-click payment to record.

**Activity**:
A record of something that happened (expense added, edited, deleted, restored, commented, payment
recorded, member joined, reminder sent). Recipients see it in their feed; unread items form the
notification badge. Activities record whether an agent acted.

**Push Notification**:
A message on a person's phone about activities that change what they owe or are owed, or that ask
them to act. Only some activities push; the rest stay in the feed. Several close together arrive
as one.

**Report**:
A person telling the server's operator that a comment, an expense, a person or a group breaks the
terms, with a reason and optional details. The operator reads it and acts by hand; the reported
person is never told.
_Avoid_: flag, complaint, abuse ticket

**Block**:
One person hiding another person's comments and stopping new contact with them: neither can add the
other to a group, befriend the other or start a direct expense with the other. Shared groups,
balances and payments keep working, so both can still settle up. Only the blocker sees it.
_Avoid_: mute, ban

**OAuth Client**:
A program that acts for a person through the API or MCP, such as an MCP client or a script. It
registers itself (dynamic registration) or is named by the URL of its metadata document. ChipIn
never verifies who wrote it, so screens show its name and host as unverified.

**Agent Connection**:
One approval a person gave an OAuth Client: the client, the scopes, and the access and refresh
tokens issued from it (a grant). It shows its last use and the person can disconnect it, which
ends its tokens at once. A request made with its token is an agent request.

**Device Code**:
The short code (`XXXX-XXXX`) an OAuth Client without a browser shows; the person enters it on the
web `/device` page or in the mobile app to approve that client.
