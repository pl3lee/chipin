export const NEW_INVITE_MEMBER = "new"

export const invitePersonId = (
  claimable: readonly { id: string; name: string }[],
  selection: string | null,
  signedInName: string | null
): string | null => {
  if (claimable.length === 0 || selection === NEW_INVITE_MEMBER) {
    return NEW_INVITE_MEMBER
  }
  if (selection !== null) {
    return claimable.some((person) => person.id === selection)
      ? selection
      : null
  }
  const name = signedInName?.trim().toLowerCase()
  if (!name) {
    return null
  }
  const matches = claimable.filter(
    (person) => person.name.trim().toLowerCase() === name
  )
  return matches.length === 1 ? (matches[0]?.id ?? null) : null
}

export const absoluteInviteUrl = (
  inviteUrl: string,
  origin: string | null
): string => {
  if (
    inviteUrl === "" ||
    origin === null ||
    origin === "" ||
    !inviteUrl.startsWith("/")
  ) {
    return inviteUrl
  }
  try {
    return new URL(inviteUrl, origin).href
  } catch {
    return inviteUrl
  }
}

export const inviteJoinedMessage = (
  groupName: string,
  claimedName?: string | null
): string =>
  claimedName
    ? `You are ${claimedName} in ${groupName}.`
    : `You joined ${groupName}.`
