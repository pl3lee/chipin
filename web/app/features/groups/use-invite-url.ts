import { absoluteInviteUrl } from "@chipin/core/group-invite"
import { useSyncExternalStore } from "react"

const subscribe = () => () => undefined
const getServerOrigin = () => null

export const useGroupInviteUrl = (inviteUrl: string): string => {
  const origin = useSyncExternalStore(
    subscribe,
    () => window.location.origin,
    getServerOrigin
  )

  return absoluteInviteUrl(inviteUrl, origin)
}
