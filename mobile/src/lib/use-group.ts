import { useGetV1GroupsByGroupId } from "@/generated/api/client"

import { successData } from "./api-response"
import { isNotFoundError } from "./errors"
import { useScreenSubscribed } from "./use-screen-subscribed"

export function useGroup(groupId: string) {
  const subscribed = useScreenSubscribed()
  const query = useGetV1GroupsByGroupId(groupId, { query: { subscribed } })
  const unavailable = Boolean(query.error && isNotFoundError(query.error))
  const group = unavailable ? undefined : successData(query.data?.data)

  return { group, query, unavailable }
}
