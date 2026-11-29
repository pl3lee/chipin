import { LegalPage, legalUpdated } from "~/features/legal/legal-page"
import { SupportPage } from "~/features/legal/support-page"

export const meta = () => [
  { title: "Support — ChipIn" },
  {
    content:
      "How to reach the people behind ChipIn, and answers to the common questions.",
    name: "description",
  },
]

export default function SupportRoute() {
  return (
    <LegalPage title="Support" updated={legalUpdated}>
      <SupportPage />
    </LegalPage>
  )
}
