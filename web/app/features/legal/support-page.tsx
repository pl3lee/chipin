import { Link } from "react-router"

import { LegalList, LegalSection, legalLinkClassName } from "./legal-page"

export function SupportPage() {
  return (
    <>
      <p className="text-[0.95rem] text-muted-foreground leading-relaxed">
        Something broken, a balance that looks wrong, or a question about the
        app? Email us and a person will read it.
      </p>

      <LegalSection title="Contact">
        <LegalList>
          <li>
            Email{" "}
            <a
              className={legalLinkClassName}
              href="mailto:support@getchipin.app"
            >
              support@getchipin.app
            </a>
            . It is the best way to reach us, including for deletion requests
            and data questions.
          </li>
          <li>
            Report a bug or ask in public on{" "}
            <a
              className={legalLinkClassName}
              href="https://github.com/pl3lee/chipin/issues"
            >
              GitHub issues
            </a>
            . Never paste a receipt, an agent token or someone's email there.
          </li>
        </LegalList>
      </LegalSection>

      <LegalSection title="What is ChipIn?">
        <p>
          A shared ledger for friends, households and trips: groups, expenses,
          payments and balances that agree with each other. It runs in a browser
          and as a mobile app, agents can use it over MCP, and anyone can
          self-host it.
        </p>
      </LegalSection>

      <LegalSection title="How do I delete my account?">
        <p>
          Open{" "}
          <strong className="font-medium">Settings → Delete account</strong> in
          the web or mobile app, or use the{" "}
          <Link className={legalLinkClassName} to="/delete-account">
            delete account page
          </Link>{" "}
          if you cannot sign in. Your name, email, avatar and sign-in links are
          erased and your sessions and connected agents are revoked. Expenses,
          payments and comments you shared stay in place under the name "Deleted
          user", so everyone else's balances stay correct.
        </p>
      </LegalSection>

      <LegalSection title="Can I get my data out?">
        <p>
          Yes.{" "}
          <strong className="font-medium">
            Settings → Import &amp; export
          </strong>{" "}
          downloads your expenses as a CSV file that the Splitwise importer also
          reads. Ask support if you need something else.
        </p>
      </LegalSection>

      <LegalSection title="How do I self-host it?">
        <p>
          Follow the deployment guide in the repository:{" "}
          <a
            className={legalLinkClassName}
            href="https://github.com/pl3lee/chipin/blob/main/deploy/README.md"
          >
            deploy/README.md
          </a>
          . It brings up the API, the web app, PostgreSQL, Redis and Caddy with
          Docker Compose. Your server keeps its own data, and the privacy policy
          on this site does not cover it.
        </p>
      </LegalSection>

      <LegalSection title="Does ChipIn move money?">
        <p>
          No. It only records what happened. Paying someone, and getting paid,
          happens outside the app with your own bank or payment app.
        </p>
      </LegalSection>

      <LegalSection title="How do I report something or block someone?">
        <p>
          In the web app, use the ⋯ beside someone&apos;s comment, on a
          friend&apos;s page or on a group page. In the app, long-press
          someone&apos;s comment. You can also open{" "}
          <strong className="font-medium">Settings → Blocked people</strong>
          to unblock someone.
        </p>
      </LegalSection>
    </>
  )
}
