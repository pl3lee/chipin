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
  const reminderKnown = personId !== meId && hasUnclaimedLine(expense)
  if (!next.let_people_claim_items || reminderKnown) {
    return next
  }

  return {
    ...next,
    needs_item_claim_confirmation:
      !isMine(next, meId) && hasUnclaimedLine(next),
  }
}

/** `itemId` is null when the failed save was the answer that no more lines are theirs. */
export type ClaimFailure = { itemId: string | null; message: string }

export type ClaimSaves = {
  failures: readonly ClaimFailure[]
  pending: readonly ItemClaimChange[]
  saved: boolean
}

export const noClaimSaves: ClaimSaves = {
  failures: [],
  pending: [],
  saved: false,
}

export const isSavingLine = (saves: ClaimSaves, itemId: string): boolean =>
  saves.pending.some((change) => change.itemId === itemId)

/** Failures stay until their line is retried or a new run of saves begins. */
export const startClaim = (
  saves: ClaimSaves,
  change: ItemClaimChange
): ClaimSaves => ({
  failures:
    saves.pending.length === 0
      ? []
      : saves.failures.filter((failure) => failure.itemId !== change.itemId),
  pending: [...saves.pending, change],
  saved: false,
})

export const finishClaim = (
  saves: ClaimSaves,
  change: ItemClaimChange,
  failure?: ClaimFailure
): ClaimSaves => {
  const failures = failure ? [...saves.failures, failure] : saves.failures
  const pending = saves.pending.filter((other) => other !== change)

  return {
    failures,
    pending,
    saved: pending.length === 0 && failures.length === 0,
  }
}

/** The expense the server last confirmed, with the changes still being saved on top. */
export const withPendingClaims = (
  confirmed: Expense,
  saves: ClaimSaves,
  meId: string
): Expense =>
  saves.pending.reduce(
    (expense, change) => withItemClaim(expense, change, meId),
    confirmed
  )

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
