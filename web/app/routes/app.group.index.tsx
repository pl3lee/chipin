import { useParams } from "react-router"

import { GroupDetail } from "~/features/groups/group-detail"

export default function AppGroupIndexRoute() {
  const { groupId } = useParams()

  if (!groupId) {
    return null
  }

  return <GroupDetail key={groupId} />
}
