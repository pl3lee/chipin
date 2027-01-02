import type { Expense, Item } from "./generated/model"

export type ItemClaimChange = { itemId: string } & (
  | { claim: boolean; personId: string }
  | { everyone: true }
)

const peopleOn = (item: Item): readonly string[] => item.person_ids ?? []

const isMine = (expense: Expense, meId: string): boolean =>
  (expense.items ?? []).some((item) => peopleOn(item).includes(meId))

const hasUnclaimedLine = (expense: Expense): boolean =>
  (expense.items ?? []).some((item) => peopleOn(item).length === 0)

/**
 * The expense as it reads once the server accepts the change. An "everyone" change
 * returns the expense as it is, because only the server knows the current roster.
 */
export const withItemClaim = (
  expense: Expense,
  change: ItemClaimChange,
  meId: string
): Expense => {
  if (!("personId" in change)) {
    return expense
  }
  const { claim, itemId, personId } = change
  const line = (expense.items ?? []).find((item) => item.id === itemId)
  if (!line || peopleOn(line).includes(personId) === claim) {
    return expense
  }
  const next: Expense = {
    ...expense,
    items: (expense.items ?? []).map((item) =>
      item.id === itemId
        ? {
            ...item,
            person_ids: claim
              ? [...peopleOn(item), personId]
              : peopleOn(item).filter((id) => id !== personId),
          }
        : item
    ),
  }
  if (!next.let_people_claim_items || personId !== meId) {
    return next
  }

  return {
    ...next,
    needs_item_claim_confirmation:
      !isMine(next, meId) && hasUnclaimedLine(next),
  }
}

/** Puts a line back after the server refuses the change. */
export const withoutItemClaim = (
  expense: Expense,
  change: ItemClaimChange,
  meId: string
): Expense =>
  "personId" in change
    ? withItemClaim(expense, { ...change, claim: !change.claim }, meId)
    : expense

export const CLAIM_HINT = "Pick the items you had. Choices save as you go."

export const EXTRAS_SPLIT_NOTE =
  "For the whole bill, split in proportion to each person's items."

export const CLAIMS_DECLINED_NOTE =
  "You said none of these are yours. Pick an item if that changes."

/**
 * How a person ends the reminder to claim without claiming a line: the label of the
 * action while the reminder is on, or `declined` once they said nothing is theirs.
 * Null when there is nothing to ask or say.
 */
export const claimPrompt = (
  expense: Expense,
  meId: string
): { action: string } | "declined" | null => {
  if (
    !expense.let_people_claim_items ||
    expense.deleted_at !== null ||
    !hasUnclaimedLine(expense)
  ) {
    return null
  }
  const mine = isMine(expense, meId)
  if (expense.needs_item_claim_confirmation) {
    return { action: mine ? "Nothing else is mine" : "None of these are mine" }
  }

  return mine ? null : "declined"
}
