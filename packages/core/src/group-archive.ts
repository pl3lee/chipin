export const archivedGroupMessage = (groupName: string): string =>
  `Archived ${groupName}.`

export const unarchivedGroupMessage = (groupName: string): string =>
  `Unarchived ${groupName}.`

export type GroupDeleteState = {
  allowed: boolean
  hint: string
}

export const groupDeleteState = (input: {
  archived: boolean
  balancesSettled: boolean
}): GroupDeleteState => ({
  allowed: input.archived && input.balancesSettled,
  hint: !input.archived
    ? "Archive this group before you delete it."
    : "Only possible when every balance is zero.",
})
