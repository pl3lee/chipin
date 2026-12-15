export const archivedGroupMessage = (groupName: string): string =>
  `Archived ${groupName}.`

export const unarchivedGroupMessage = (groupName: string): string =>
  `Unarchived ${groupName}.`

export const groupDeleteBlocker = (input: {
  archived: boolean
  balancesSettled: boolean
}): string | null =>
  !input.archived
    ? "Archive this group before you delete it."
    : input.balancesSettled
      ? null
      : "Only possible when every balance is zero."
