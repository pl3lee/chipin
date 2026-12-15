import { inviteTokenFromUrl } from "@/lib/group-invite"
import { inviteLinkTarget, inviteServerHref } from "@/lib/invite-server"
import {
  getSession,
  isInviteLinkDismissed,
  keepPendingInvite,
  undismissInviteLink,
} from "@/session/store"

type NativeIntent = {
  initial: boolean
  path: string
}

// The saved session is not read yet when this runs.
export const redirectSystemPath = ({ initial, path }: NativeIntent): string => {
  const target = inviteLinkTarget(path)
  if (target.kind === "server") {
    if (isInviteLinkDismissed(target.origin, target.token)) {
      if (initial) {
        return "/"
      }
      undismissInviteLink(target.origin, target.token)
    }
    return inviteServerHref(target)
  }

  if (getSession().token !== null) {
    return target.path
  }

  const token = inviteTokenFromUrl(target.path)
  if (token === null) {
    return target.path
  }

  keepPendingInvite({ pasted: null, token })
  return "/"
}
