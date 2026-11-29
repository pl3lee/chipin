import { LegalPage, legalUpdated } from "~/features/legal/legal-page"
import { TermsOfUse } from "~/features/legal/terms-of-use"

export const meta = () => [
  { title: "Terms of use — ChipIn" },
  {
    content: "The terms for using the hosted ChipIn service at getchipin.app.",
    name: "description",
  },
]

export default function TermsRoute() {
  return (
    <LegalPage title="Terms of use" updated={legalUpdated}>
      <TermsOfUse />
    </LegalPage>
  )
}
