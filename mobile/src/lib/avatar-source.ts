import { isLocalAvatarUrl } from "@chipin/core/avatar"
import { useMemo } from "react"
import type { ImageURISource } from "react-native"

import { useSession } from "@/session/use-session"

export const avatarSource = (
  avatarUrl: string | undefined,
  origin: string | null,
  token: string | null
): ImageURISource | undefined => {
  if (!avatarUrl) {
    return undefined
  }

  if (isLocalAvatarUrl(avatarUrl)) {
    if (!origin || !token) {
      return undefined
    }
    try {
      const uri = new URL(avatarUrl, origin)
      if (uri.protocol !== "https:" && uri.protocol !== "http:") {
        return undefined
      }
      return {
        headers: { Authorization: `Bearer ${token}` },
        uri: uri.toString(),
      }
    } catch {
      return undefined
    }
  }

  try {
    const url = new URL(avatarUrl)
    if (
      url.protocol !== "https:" ||
      url.username !== "" ||
      url.password !== ""
    ) {
      return undefined
    }
    return { uri: url.toString() }
  } catch {
    return undefined
  }
}

export const useAvatarSource = (
  avatarUrl: string | undefined
): ImageURISource | undefined => {
  const session = useSession()
  return useMemo(
    () => avatarSource(avatarUrl, session.origin, session.token),
    [avatarUrl, session.origin, session.token]
  )
}
