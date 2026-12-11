import { Link } from "react-router"

import { LegalList, LegalSection, legalLinkClassName } from "./legal-page"

export function PrivacyPolicy() {
  return (
    <>
      <p className="text-[0.95rem] text-muted-foreground leading-relaxed">
        ChipIn records who paid for shared costs and who owes whom. This page
        says exactly what the hosted service at getchipin.app keeps, who else
        sees it, and how to get rid of it.
      </p>

      <LegalSection title="Who we are">
        <p>
          ChipIn is an open-source app, published under the MIT license at{" "}
          <a
            className={legalLinkClassName}
            href="https://github.com/pl3lee/chipin"
          >
            github.com/pl3lee/chipin
          </a>
          . This policy covers the service we run at getchipin.app. A
          self-hosted ChipIn server is run by whoever owns it, keeps its own
          records and answers to its own rules; this policy does not cover it.
        </p>
        <p>
          Questions, requests and complaints go to{" "}
          <a className={legalLinkClassName} href="mailto:support@getchipin.app">
            support@getchipin.app
          </a>
          .
        </p>
      </LegalSection>

      <LegalSection title="What we store">
        <p>
          Everything below comes from what the app itself writes down. We do not
          collect anything else about you.
        </p>
        <LegalList>
          <li>
            <strong className="font-medium">Your account:</strong> name, email
            address, the Google account ID you sign in with (or the Apple
            account ID if you sign in with Apple), avatar URL and default
            currency.
          </li>
          <li>
            <strong className="font-medium">Sign-in:</strong> the email address
            the provider returns and whether it is verified, which app a Sign in
            with Apple token belongs to, whether that address came from Apple's
            private relay, and a refresh token the server keeps only to revoke
            the Apple sign-in when you delete your account. We also record
            whether that address may link you to a placeholder, when you
            finished the introduction, and who you share a group or an expense
            with or have added, and since when, so the app can offer them as
            friends.
          </li>
          <li>
            <strong className="font-medium">Groups and people:</strong> group
            names and kinds, who belongs to each group, and the names and email
            addresses of placeholders someone added before that person signed
            in.
          </li>
          <li>
            <strong className="font-medium">Ledger entries:</strong> expenses
            and payments with their descriptions, amounts, currencies, dates,
            categories, split details, itemized lines and notes.
          </li>
          <li>
            <strong className="font-medium">Receipts:</strong> the images and
            PDFs you attach to an expense, stored as files on the server.
          </li>
          <li>
            <strong className="font-medium">Comments</strong> on expenses, and
            the history of what changed on them.
          </li>
          <li>
            <strong className="font-medium">Currency conversions:</strong> the
            rates a conversion used, where they came from, and the entries it
            created.
          </li>
          <li>
            <strong className="font-medium">Activity:</strong> what happened in
            a group or expense, when, who did it, and whether an agent did it on
            someone's behalf.
          </li>
          <li>
            <strong className="font-medium">Recurring schedules</strong> for
            expenses that repeat.
          </li>
          <li>
            <strong className="font-medium">Connected agents:</strong> the name
            and address of each agent you approved, the access you gave it, when
            you approved it and when it last used that access. ChipIn stores
            only hashes of an agent's tokens, never the tokens themselves. A
            client that registered itself keeps the IP address and browser or
            client string of the request that started it, until the account that
            approved it is deleted; a registration nobody approved is kept, with
            its IP address and browser or client string.
          </li>
          <li>
            <strong className="font-medium">Sessions:</strong> a hash of your
            session token, kept in the server's Redis store until it expires or
            you sign out.
          </li>
          <li>
            <strong className="font-medium">Notifications:</strong> the push
            token Expo issues for a phone that turns notifications on, whether
            it is an iPhone or an Android phone, and which kinds of notification
            you kept on. It is not an advertising identifier and is not used to
            track you.
          </li>
          <li>
            <strong className="font-medium">Server logs:</strong> for each API
            request, the method, path, status, duration and the request and
            response bodies, with keys, tokens and passwords redacted and bodies
            cut off at 16 KB. Agent sign-in events also record the client IP
            address.
          </li>
        </LegalList>
      </LegalSection>

      <LegalSection title="Analytics and crash reports">
        <p>
          We use PostHog (hosted in the United States) to fix errors and to
          understand which parts of ChipIn people use. When it is on, the API,
          the web app and the mobile app send:
        </p>
        <LegalList>
          <li>
            <strong className="font-medium">Error and crash reports,</strong>{" "}
            with the message and stack trace, for a server error, a failed page
            load and an unhandled error or promise rejection in the app.
          </li>
          <li>
            <strong className="font-medium">Four usage events:</strong> signing
            up, creating a group, adding an expense and recording a payment.
          </li>
          <li>
            <strong className="font-medium">Device and app details:</strong> the
            app version, the operating system, and the type of browser or phone.
          </li>
          <li>
            <strong className="font-medium">A pseudonymous user ID:</strong> the
            internal ID of your ChipIn account, used to tell repeat errors and
            events apart. It is not your name, your email address or a device
            advertising ID.
          </li>
        </LegalList>
        <p>
          These reports never include names, email addresses, expense amounts,
          currencies, notes, receipts or anything else you type. Page addresses,
          including claim and invite links and search terms, are removed before
          anything is sent. ChipIn does not record your session, does not
          autocapture the screens you touch or read, and never uses this data
          for advertising, profiling or tracking you across other apps or sites.
          Analytics is on only when the server you use provides a PostHog
          project key, and self-hosted servers send nothing: the app asks the
          server it is connected to, and does nothing when the answer is no
          analytics.
        </p>
      </LegalSection>

      <LegalSection title="What we do not do">
        <p>
          No advertising. No selling or renting data. No tracking pixels, no
          session recording, no device advertising ID and no profiling. Nothing
          we collect is shared with a data broker.
        </p>
      </LegalSection>

      <LegalSection title="Who else sees your data">
        <LegalList>
          <li>
            <strong className="font-medium">Google</strong> signs you in and
            tells us your account ID, name, email and avatar.{" "}
            <strong className="font-medium">Apple</strong> does the same when
            you sign in with Apple.
          </li>
          <li>
            <strong className="font-medium">Exchange-rate providers</strong> —
            Frankfurter (api.frankfurter.dev) and the fawazahmed0 currency API —
            answer our rate requests. They receive currency codes only, never
            anything about you.
          </li>
          <li>
            <strong className="font-medium">PostHog</strong> (United States)
            answers our error and usage reports as described above.
          </li>
          <li>
            <strong className="font-medium">Expo</strong> delivers a push
            notification to your phone. Its push service receives the text of
            that notification — names, expense descriptions, amounts and comment
            text — and hands it to Apple or Google, which delivers it to the
            phone. Only a phone that turned notifications on is addressed.
          </li>
          <li>
            <strong className="font-medium">DigitalOcean</strong> hosts the
            server and its database in the Toronto region.{" "}
            <strong className="font-medium">Cloudflare</strong> runs the
            domain's DNS and proxies traffic to it.
          </li>
        </LegalList>
        <p>
          These providers only do the job above for us. We do not let anyone
          else have your data for their own purposes, and we do not sell it.
        </p>
      </LegalSection>

      <LegalSection title="How long we keep it">
        <p>
          Until you delete your account. Deleting it erases your personal
          details — name, email address, avatar and sign-in links — revokes your
          sessions and connected agents, and asks Apple to revoke the sign-in
          token if you signed in with Apple. Records you share with other
          people, such as expenses, payments and comments, stay in place under
          the name "Deleted user", so everyone else's balances keep adding up.
        </p>
        <p>
          An expense, payment or comment you delete disappears from the ledger,
          but its record stays on the server while its group exists. A record
          between friends, outside a group, stays. Names and email addresses of
          people you added who never signed in stay too.
        </p>
        <p>
          Removing or replacing a receipt deletes its file. A receipt file you
          did not remove first can stay on the server after the expense or the
          group is deleted. When you delete your account, the groups that no
          other signed-in person shares go with it, and so do the receipt files
          of the expenses in them, including expenses you had deleted.
        </p>
        <p>
          Backups are kept for up to 30 days before they age out on their own.
        </p>
      </LegalSection>

      <LegalSection title="Your choices">
        <LegalList>
          <li>
            Delete your account in the app under{" "}
            <strong className="font-medium">Settings → Delete account</strong>,
            or on the{" "}
            <Link className={legalLinkClassName} to="/delete-account">
              delete account page
            </Link>
            .
          </li>
          <li>
            Take a copy of your expenses as CSV from{" "}
            <strong className="font-medium">
              Settings → Import &amp; export
            </strong>
            .
          </li>
          <li>
            Ask{" "}
            <a
              className={legalLinkClassName}
              href="mailto:support@getchipin.app"
            >
              support@getchipin.app
            </a>{" "}
            for anything else, including a copy of the data we still hold about
            you.
          </li>
        </LegalList>
      </LegalSection>

      <LegalSection title="Children">
        <p>
          ChipIn is not for children under 13, and we do not knowingly keep
          their data. Write to us if you think a child has an account here and
          we will delete it.
        </p>
      </LegalSection>

      <LegalSection title="Changes">
        <p>
          If this policy changes, the date at the top changes with it. We will
          tell people in the app before a change that matters takes effect.
        </p>
      </LegalSection>
    </>
  )
}
