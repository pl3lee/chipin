import { Share } from "react-native"

export function shareGroupInvite(groupName: string, inviteUrl: string) {
  const title = `Join ${groupName} on ChipIn`
  return Share.share({ message: inviteUrl, title }, { dialogTitle: title })
}
