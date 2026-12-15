import { useSettleUp } from "~/features/settle-up/settle-up-context"

import { GroupBalances } from "./group-balances"
import {
  GroupPageFailed,
  GroupPageSkeleton,
  GroupPageUnavailable,
  GroupSubPageHeader,
  useGroupPage,
} from "./group-page"
import { GroupTotals } from "./group-totals"

export function GroupBalancesPage() {
  const {
    balances,
    group,
    groupFailed,
    groupId,
    groupRetrying,
    isLoading,
    me,
    retryGroup,
    unavailable,
  } = useGroupPage()
  const settleUp = useSettleUp()

  if (unavailable) {
    return <GroupPageUnavailable />
  }

  if (isLoading) {
    return <GroupPageSkeleton />
  }

  if (!group && groupFailed) {
    return <GroupPageFailed onRetry={retryGroup} retrying={groupRetrying} />
  }

  if (!group) {
    return <GroupPageUnavailable />
  }

  return (
    <div className="py-5 lg:py-8">
      <GroupSubPageHeader group={group} title="Balances & totals" />
      <div className="mt-6 grid gap-8">
        <GroupBalances
          balances={balances}
          defaultCurrency={group.default_currency}
          groupId={groupId}
          groupName={group.name}
          meId={me.id}
          onRecordPayment={(personId) => settleUp.open({ groupId, personId })}
        />
        <GroupTotals groupId={groupId} />
      </div>
    </div>
  )
}
