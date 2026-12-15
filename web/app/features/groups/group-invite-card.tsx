import {
  INVITE_CARD_BUTTON,
  INVITE_CARD_TITLE,
  invitePeopleBody,
} from "@chipin/core/group-invite"
import { Link2 } from "lucide-react"

import { Button } from "~/components/ui/button"

export function GroupInviteCard({
  onShare,
  placeholderNames,
}: {
  onShare: () => void
  placeholderNames: readonly string[]
}) {
  return (
    <section className="max-w-md rounded-[10px] border border-border bg-card px-4 py-4">
      <h2 className="font-heading font-semibold text-base">
        {INVITE_CARD_TITLE}
      </h2>
      <p className="mt-1 text-muted-foreground text-sm">
        {invitePeopleBody(placeholderNames)}
      </p>
      <Button className="mt-3 w-full" onClick={onShare} variant="outline">
        <Link2 />
        {INVITE_CARD_BUTTON}
      </Button>
    </section>
  )
}
