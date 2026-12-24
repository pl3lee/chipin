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

      <nav
        aria-label="On this page"
        className="rounded-[10px] border border-border bg-card px-4 py-3 text-sm"
      >
        <ul className="flex flex-wrap gap-x-5 gap-y-1.5">
          <li>
            <a className={legalLinkClassName} href="#what-we-store">
              What we store
            </a>
          </li>
          <li>
            <a
              className={legalLinkClassName}
              href="#analytics-and-crash-reports"
            >
              Analytics and crash reports
            </a>
          </li>
          <li>
            <a className={legalLinkClassName} href="#your-choices">
              Your choices and deletion
            </a>
          </li>
        </ul>
      </nav>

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

      <LegalSection id="what-we-store" title="What we store">
        <p>
          Everything below comes from what the app itself writes down. We do not
          collect anything else about you.
        </p>
        <LegalList>
          <li>
            <strong className="font-medium">Your account:</strong> name, email
            address, the Google account ID you sign in with (or the Apple
            account ID if you sign in with Apple), avatar URL, the profile photo
            you upload and default currency.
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
            only hashes of an agent's tokens, never the tokens themselves.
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
            <strong className="font-medium">Server logs</strong> record the
            request method, the kind of route, the status, how long it took and
            a request ID for API requests apart from health checks and telemetry
            relay calls. They do not record the address opened or request and
            response bodies.
          </li>
        </LegalList>
      </LegalSection>

      <LegalSection
        id="analytics-and-crash-reports"
        title="Analytics and crash reports"
      >
        <p>
          We use PostHog, hosted in the United States, for getchipin.app to fix
          errors and to understand which parts of ChipIn people use. A
          self-hosted server operator chooses one provider for events and
          errors, either a PostHog-compatible destination or an OTLP collector,
          or turns them off. Structured logs follow a separate switch. A fresh
          install sends nothing until its operator configures one, there is no
          fallback to the official PostHog project and no project key shipped in
          the app, and the app sends nothing when discovery fails or the
          settings are missing.
        </p>
        <p>
          When events, errors or structured logs are on for the server you use,
          they send the following.
        </p>
        <LegalList>
          <li>
            <strong className="font-medium">
              Error and crash reports, cleaned up before sending,
            </strong>{" "}
            for a server error, a failed page load or an unhandled error in the
            app.
          </li>
          <li>
            <strong className="font-medium">Usage events.</strong> Each is sent
            only when it happens and only when events are on for that server.
            They cover signing up and signing in, creating or joining a group,
            creating or accepting an invite, adding, editing or deleting an
            expense, recording a payment, starting to settle up, uploading a
            receipt, finishing the introduction, and an expense submission
            failing or a receipt upload failing. A few add a fixed detail like
            the sign-in provider or the split method.
          </li>
          <li>
            <strong className="font-medium">
              Structured logs and operational diagnostics,
            </strong>{" "}
            fixed-name reports of failures and slow requests with the platform,
            a status code, how long they took and a request ID. Ordinary
            successful traffic is sampled, while failures and slow requests are
            kept.
          </li>
          <li>
            <strong className="font-medium">Device and app details</strong>{" "}
            cover the platform (web, iOS or Android, and the web server), the
            app version, the operating system and the device type.
          </li>
          <li>
            <strong className="font-medium">A pseudonymous user ID:</strong> the
            internal ID of your ChipIn account, used to tell repeat errors and
            events apart. It is not your name, your email address or a device
            advertising ID.
          </li>
          <li>
            <strong className="font-medium">Masked session replays,</strong>{" "}
            only if you turn them on as described below.
          </li>
        </LegalList>
        <p>
          Reports are named by the internal ID of your ChipIn account. They do
          not include names, email addresses, expense amounts, currencies,
          notes, receipts or anything else you type, and link addresses, query
          strings and search terms are not sent with them. ChipIn does not
          autocapture the screens you touch or read, and this data is not used
          for advertising or tracking you across other apps or sites.
        </p>
        <p>
          Session replay is off by default. In the web app, Settings shows a
          switch titled Share masked session replays only when the connected
          server advertises a non-zero replay rate through PostHog. The standard
          mobile app build never records replays and does not show that switch.
          A verified mobile build may show it only when the server advertises a
          non-zero replay rate and masking has been verified for that build. The
          server rate controls web replay independently and does not turn mobile
          replay on. Turning it on is a choice for that server, that account and
          that device, and Settings explains the destination, the sampling and
          how to turn it off in Settings. If the server changes its PostHog
          destination, replay stays off until you turn it on again for the new
          destination. The server sets how often sessions are sampled and a
          session is sampled at most once. Recording stops when you turn it off,
          sign out, change server or open a sensitive screen. Sign-in, invite
          and claim, receipt and expense editor screens are not recorded. Text,
          inputs and images are masked on screens that can be recorded, and
          replay does not start where masking cannot be verified.
        </p>
      </LegalSection>

      <LegalSection title="What we do not do">
        <p>
          No advertising. No selling or renting data. No tracking pixels, no
          session recording by default and none at all unless you turn it on in
          Settings, no device advertising ID and no profiling. Nothing we
          collect is shared with a data broker.
        </p>
      </LegalSection>

      <LegalSection title="Reports and blocks">
        <p>
          A report stores who sent it, the reported item and a copy of its text
          at that moment, the reason and any optional details. It may be posted
          to the server operator&apos;s notification channel so they can review
          it. A block is visible only to the person who made it; the blocked
          person is not told.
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
            receives the hosted service error and usage reports described above,
            and masked replays only if you turn them on. Structured logs go to a
            log collector chosen by the server operator when they are turned on.
            A self-hosted server sends events and errors to the one provider its
            operator chose, either a PostHog-compatible destination or an OTLP
            collector, and this policy does not cover that operator's choices.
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
          Removing or replacing a receipt deletes its file. Replacing or
          removing your profile photo deletes the previous photo file. Uploaded
          profile photos are scaled to at most 512 pixels on the longest side
          and re-encoded to strip metadata. A receipt file you did not remove
          first can stay on the server after the expense or the group is
          deleted. When you delete your account, the groups that no other
          signed-in person shares go with it, and so do the receipt files of the
          expenses in them, including expenses you had deleted.
        </p>
        <p>
          Analytics, error and structured log reports are kept by the
          destination the connected server's operator chose, for as long as that
          destination's settings keep them. Turning off masked session replays
          stops new recording and does not by itself delete recordings already
          sent.
        </p>
        <p>
          Backups are kept for up to 30 days before they age out on their own.
        </p>
      </LegalSection>

      <LegalSection id="your-choices" title="Your choices">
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
