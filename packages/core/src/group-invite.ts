export const NEW_INVITE_MEMBER = "new"

export const INVITE_COPY_FAILED = "Could not copy the link."

export const INVITE_CARD_TITLE = "Invite people"

export const INVITE_CARD_BUTTON = "Share invite link"

export type InviteChoice<P extends { id: string; name: string }> =
  | { kind: "pending" }
  | { kind: "new" }
  | { kind: "claim"; person: P }

/** Returns the choice to act on and the matched row: pending needs a tap, new joins as a new person, claim claims that placeholder, and matchedPersonId is the one placeholder whose name matches the signed-in name (or null when none or several do). */
export const inviteChoice = <P extends { id: string; name: string }>(
  claimable: readonly P[],
  selection: string | null,
  signedInName: string | null
): { choice: InviteChoice<P>; matchedPersonId: string | null } => {
  const name = signedInName?.trim().toLowerCase()
  const matches =
    name && name !== ""
      ? claimable.filter((person) => person.name.trim().toLowerCase() === name)
      : []
  const matchedPersonId = matches.length === 1 ? (matches[0]?.id ?? null) : null

  if (claimable.length === 0 || selection === NEW_INVITE_MEMBER) {
    return { choice: { kind: "new" }, matchedPersonId }
  }
  if (selection !== null) {
    const person = claimable.find((candidate) => candidate.id === selection)
    return {
      choice: person ? { kind: "claim", person } : { kind: "pending" },
      matchedPersonId,
    }
  }
  const matched =
    matchedPersonId === null
      ? undefined
      : claimable.find((person) => person.id === matchedPersonId)
  return {
    choice: matched ? { kind: "claim", person: matched } : { kind: "pending" },
    matchedPersonId,
  }
}

export const INVITE_CLAIM_TITLE = "Which one is you?"

export const inviteClaimBody = (groupName: string): string =>
  `These people are in ${groupName}. Pick yourself to keep their expenses.`

export const INVITE_MATCH_BADGE = "Matches your name"

export const INVITE_NEW_PERSON_LABEL = "I'm not on this list"

export const inviteNewPersonDescription = (signedInAs: string): string =>
  `Join as a new person: ${signedInAs}`

export const INVITE_PLACEHOLDER_DESCRIPTION = "Placeholder in this group"

export const INVITE_CLAIM_INFO_TITLE = "Claiming keeps their expenses"

export const inviteClaimInfoBody = (name: string): string =>
  `You will see every expense ${name} added, and their balances move to you.`

export const inviteJoinLabel = <P extends { id: string; name: string }>(
  choice: InviteChoice<P>,
  groupName: string
): string =>
  choice.kind === "claim"
    ? `Join as ${choice.person.name}`
    : `Join ${groupName}`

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

const formatInviteNameList = (names: readonly string[]): string => {
  if (names.length === 0) {
    return ""
  }
  if (names.length === 1) {
    return names[0] ?? ""
  }
  if (names.length === 2) {
    return `${names[0]} and ${names[1]}`
  }
  if (names.length === 3) {
    return `${names[0]}, ${names[1]} and ${names[2]}`
  }
  return `${names[0]}, ${names[1]} and ${names.length - 2} others`
}

export const invitePeopleBody = (
  placeholderNames: readonly string[]
): string =>
  placeholderNames.length === 0
    ? "Share a link so people can join."
    : `Share a link so ${formatInviteNameList(placeholderNames)} can join.`

export const inviteJoinedMessage = (
  groupName: string,
  claimedName: string | null
): string =>
  claimedName
    ? `You are ${claimedName} in ${groupName}.`
    : `You joined ${groupName}.`
