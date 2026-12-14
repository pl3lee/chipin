import { absoluteInviteUrl } from "@chipin/core/group-invite"
import { useEffect, useState } from "react"

export const useGroupInviteUrl = (inviteUrl: string): string => {
  const [origin, setOrigin] = useState<string | null>(null)

  useEffect(() => {
    setOrigin(window.location.origin)
  }, [])

  return absoluteInviteUrl(inviteUrl, origin)
}
