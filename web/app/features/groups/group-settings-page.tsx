import {
  GroupPageFailed,
  GroupPageSkeleton,
  GroupPageUnavailable,
  GroupSubPageHeader,
  useGroupPage,
} from "./group-page"
import { GroupSettings } from "./group-settings"

export function GroupSettingsPage() {
  const {
    balances,
    group,
    groupFailed,
    groupRetrying,
    isLoading,
    me,
    retryGroup,
    unavailable,
  } = useGroupPage()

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
      <GroupSubPageHeader group={group} title="Settings" />
      <div className="mt-6">
        <GroupSettings
          balances={balances}
          key={group.id}
          group={group}
          meId={me.id}
        />
      </div>
    </div>
  )
}
