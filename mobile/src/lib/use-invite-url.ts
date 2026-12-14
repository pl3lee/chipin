import { absoluteInviteUrl } from "@chipin/core/group-invite"

import { useSession } from "@/session/use-session"

export const useGroupInviteUrl = (inviteUrl: string): string =>
  absoluteInviteUrl(inviteUrl, useSession().origin)
