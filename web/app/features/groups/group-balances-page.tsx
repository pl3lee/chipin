import { Skeleton } from "~/components/ui/skeleton"
import { useSettleUp } from "~/features/settle-up/settle-up-context"

import { GroupBalances } from "./group-balances"
import {
  GroupPageSkeleton,
  GroupPageUnavailable,
  GroupSubPageHeader,
  useGroupPage,
} from "./group-page"
import { GroupSectionError } from "./group-section-error"
import { GroupTotals } from "./group-totals"

export function GroupBalancesPage() {
  const {
    balances,
    balancesFailed,
    balancesLoading,
    balancesRetrying,
    group,
    groupId,
    isLoading,
    me,
    retryBalances,
  } = useGroupPage()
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
        {balancesLoading ? (
          <Skeleton className="h-24 w-full" />
        ) : balancesFailed || !balances ? (
          <GroupSectionError
            onRetry={retryBalances}
            retrying={balancesRetrying}
            section="balances"
          />
        ) : (
          <GroupBalances
            balances={balances}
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
