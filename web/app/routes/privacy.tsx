import { LegalPage, legalUpdated } from "~/features/legal/legal-page"
import { PrivacyPolicy } from "~/features/legal/privacy-policy"

export const meta = () => [
  { title: "Privacy policy — ChipIn" },
  {
    content:
      "What ChipIn stores, who else sees it, how long it keeps it and how to delete your account.",
    name: "description",
  },
]

export default function PrivacyRoute() {
  return (
    <LegalPage title="Privacy policy" updated={legalUpdated}>
      <PrivacyPolicy />
    </LegalPage>
  )
}
