import { SectionError } from "~/components/section-error"
import { Skeleton } from "~/components/ui/skeleton"
import { useSettleUp } from "~/features/settle-up/settle-up-context"
import { GroupBalances } from "./group-balances"
import {
  GroupPageSkeleton,
  GroupPageUnavailable,
  GroupSubPageHeader,
  useGroupPage,
} from "./group-page"
import { GroupTotals } from "./group-totals"

export function GroupBalancesPage() {
  const { balances, group, groupId, isLoading, me } = useGroupPage()
  const settleUp = useSettleUp()

  if (isLoading && !group) {
    return <GroupPageSkeleton />
  }

  if (!group) {
    return <GroupPageUnavailable />
  }

  return (
    <div className="py-5 lg:py-8">
      <GroupSubPageHeader group={group} title="Balances & totals" />
      <div className="mt-6 grid gap-8">
        {balances.state === "loading" ? (
          <Skeleton className="h-24 w-full" />
        ) : balances.state === "failed" || !balances.data ? (
          <SectionError
            onRetry={balances.retry}
            retrying={balances.retrying}
            section="balances"
          />
        ) : (
          <GroupBalances
            balances={balances.data}
            defaultCurrency={group.default_currency}
            groupId={groupId}
            groupName={group.name}
            meId={me.id}
            onRecordPayment={(personId) => settleUp.open({ groupId, personId })}
          />
        )}
        <GroupTotals groupId={groupId} />
      </div>
    </div>
  )
}
