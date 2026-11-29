import { inviteTokenFromUrl } from "@/lib/group-invite"
import { getSession, keepPendingInvite } from "@/session/store"

type NativeIntent = {
  initial: boolean
  path: string
}

// Opening an invite before sign-in lands on the sign-in screen with the token
// kept, so the sign-in check accepts the account and the join screen follows.
export const redirectSystemPath = ({ path }: NativeIntent): string => {
  if (getSession().token !== null) {
    return path
  }

  const token = inviteTokenFromUrl(path)
  if (token === null) {
    return path
  }

  keepPendingInvite(token)
  return "/"
}
