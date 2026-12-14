export type ClaimChange<T> = {
  claimed: boolean
  item: T
}

/**
 * The writes a claim picker should make: only lines the person toggled whose
 * intended state still differs from the confirmed state, in line order.
 */
export const myClaimChanges = <
  T extends { id: string; person_ids?: readonly string[] | null },
>(
  items: readonly T[],
  selectedIds: readonly string[],
  toggledIds: readonly string[],
  meId: string
): ClaimChange<T>[] => {
  const toggled = new Set(toggledIds)
  const selected = new Set(selectedIds)
  return items.flatMap((item) => {
    if (!toggled.has(item.id)) {
      return []
    }
    const claimed = selected.has(item.id)
    const confirmed = (item.person_ids ?? []).includes(meId)
    return claimed === confirmed ? [] : [{ claimed, item }]
  })
}
