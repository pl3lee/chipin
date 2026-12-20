import { Link } from "react-router"

import { LegalList, LegalSection, legalLinkClassName } from "./legal-page"

export function TermsOfUse() {
  return (
    <>
      <p className="text-[0.95rem] text-muted-foreground leading-relaxed">
        These terms cover the hosted ChipIn service at getchipin.app. The
        software itself is open source and MIT licensed; if you run your own
        server, its owner sets the terms.
      </p>

      <LegalSection title="What ChipIn is">
        <p>
          ChipIn is a ledger: it records who paid for what and who owes whom. It
          is not a payment service. It never moves money, never touches a bank
          account or card, and cannot settle a debt for you. A balance in ChipIn
          is a record you and the people in your group agree on.
        </p>
      </LegalSection>

      <LegalSection title="Your account">
        <LegalList>
          <li>
            Sign in by email, Google or Apple, depending on which options your
            server offers. Use one ChipIn account per person.{" "}
            <Link className={legalLinkClassName} to="/#sign-in-options">
              View sign-in options
            </Link>
            .
          </li>
          <li>
            You are responsible for what happens through your account and the
            agents you connect to it.
          </li>
          <li>
            Connect only agents you trust, and disconnect one in
            <strong className="font-medium"> Settings → Agents</strong> when you
            stop using it.
          </li>
        </LegalList>
      </LegalSection>

      <LegalSection title="Acceptable use">
        <p>
          ChipIn has no tolerance for objectionable content or abusive
          behaviour. Do not put harassment, hate, sexual content, threats, spam
          or illegal content in comments, names or expenses. You can report
          content or block a person in the app. Reports to getchipin.app are
          reviewed within 24 hours, and content that breaks these terms is
          removed. The operator of a self-hosted server handles its own reports.
        </p>
        <p>Do not use ChipIn to:</p>
        <LegalList>
          <li>
            break the law, or record debts that come from something illegal;
          </li>
          <li>
            break into, overload or probe the service, or get around its rate
            limits and permissions;
          </li>
          <li>
            upload content that is not yours to upload, or a receipt holding
            someone else's card number or personal details without their
            agreement;
          </li>
          <li>
            harass the people you share a group with, or spam them with
            reminders.
          </li>
        </LegalList>
        <p>
          We may suspend or close an account that does any of this, and we will
          say why when we do. A suspended account can ask{" "}
          <a className={legalLinkClassName} href="mailto:support@getchipin.app">
            support@getchipin.app
          </a>{" "}
          for a copy of its data.
        </p>
      </LegalSection>

      <LegalSection title="Your content">
        <p>
          What you put into ChipIn stays yours. You give us permission to store
          it and show it to the people you share a group or expense with, which
          is the whole point of the app. Deleting your account works as
          described in the{" "}
          <Link className={legalLinkClassName} to="/privacy">
            privacy policy
          </Link>
          .
        </p>
      </LegalSection>

      <LegalSection title="No warranty">
        <p>
          ChipIn is provided "as is", without warranty of any kind, as the MIT
          license says. We do not promise that it stays online, that it is free
          of mistakes, or that a stored balance is right for a legal dispute.
          Keep your own records — the CSV export exists for that.
        </p>
      </LegalSection>

      <LegalSection title="Limits of liability">
        <p>
          To the extent the law allows, we are not liable for lost data, lost
          money, or indirect or consequential damages that come from using
          ChipIn. Nothing here limits a right you have under the law where you
          live.
        </p>
      </LegalSection>

      <LegalSection title="Ending your use">
        <p>
          You can stop at any time by deleting your account, and you can stop
          using a self-hosted server by asking its owner. We may close the
          hosted service, or your account on it, if these terms are broken or if
          the service has to shut down; we will give notice in the app when we
          can.
        </p>
      </LegalSection>

      <LegalSection title="Changes and contact">
        <p>
          If these terms change, the date at the top changes with it, and we
          will announce a change that matters in the app before it takes effect.
          Continuing to use ChipIn after that means you accept the new terms.
          Write to{" "}
          <a className={legalLinkClassName} href="mailto:support@getchipin.app">
            support@getchipin.app
          </a>{" "}
          with any question about them.
        </p>
      </LegalSection>
    </>
  )
}
