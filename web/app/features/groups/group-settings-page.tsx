import {
  GroupPageSkeleton,
  GroupPageUnavailable,
  GroupSubPageHeader,
  useGroupPage,
} from "./group-page"
import { GroupSettings } from "./group-settings"

export function GroupSettingsPage() {
  const { group, groupNotFound, isLoading, me } = useGroupPage()

  if (isLoading) {
    return <GroupPageSkeleton />
  }

  if (groupNotFound || !group) {
    return <GroupPageUnavailable />
  }

  return (
    <div className="py-5 lg:py-8">
      <GroupSubPageHeader group={group} title="Settings" />
      <div className="mt-6">
        <GroupSettings key={group.id} group={group} meId={me.id} />
      </div>
    </div>
  )
}
