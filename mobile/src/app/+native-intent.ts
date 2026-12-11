import { inviteTokenFromUrl } from "@/lib/group-invite"
import { inviteLinkTarget } from "@/lib/invite-server"
import { getSession, keepPendingInvite } from "@/session/store"

type NativeIntent = {
  initial: boolean
  path: string
}

// The saved session is not read yet when this runs, so a link that names a
// server goes to the confirmation screen, which decides once the session has
// loaded. Every other invite keeps its token for sign-in and lands on the
// sign-in screen.
export const redirectSystemPath = ({ path }: NativeIntent): string => {
  const target = inviteLinkTarget(path)
  if (target.kind === "server") {
    return `/invite-server?origin=${encodeURIComponent(target.origin)}&token=${encodeURIComponent(target.token)}`
  }

  if (getSession().token !== null) {
    return target.path
  }

  const token = inviteTokenFromUrl(target.path)
  if (token === null) {
    return target.path
  }

  keepPendingInvite(token)
  return "/"
}
