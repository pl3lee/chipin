import { isLocalAvatarUrl } from "@chipin/core/avatar"

/**
 * Local photos stay on this origin so the web proxy adds the session; external
 * photos load directly over HTTPS without ChipIn credentials.
 */
export const avatarImageSrc = (
  avatarUrl: string | null | undefined
): string | null => {
  if (!avatarUrl) {
    return null
  }
  if (isLocalAvatarUrl(avatarUrl)) {
    return avatarUrl
  }

  try {
    const url = new URL(avatarUrl)
    if (
      url.protocol !== "https:" ||
      url.username !== "" ||
      url.password !== ""
    ) {
      return null
    }
    return url.toString()
  } catch {
    return null
  }
}
