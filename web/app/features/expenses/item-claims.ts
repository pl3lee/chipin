import type { Expense, Item } from "~/generated/api/model"
import { midSentenceName } from "~/lib/person-name"
import { pluralize } from "~/lib/plural"

const itemsOf = (expense: Expense): Item[] => expense.items ?? []

export const itemPeople = (item: Item): string[] => item.person_ids ?? []

export const isClaimChecklist = (expense: Expense): boolean =>
  expense.kind === "expense" &&
  expense.split_method === "itemized" &&
  expense.group_id !== null &&
  itemsOf(expense).length > 0

const unclaimedItems = (expense: Expense): Item[] =>
  isClaimChecklist(expense)
    ? itemsOf(expense).filter((item) => itemPeople(item).length === 0)
    : []

export const unclaimedCount = (expense: Expense): number =>
  unclaimedItems(expense).length

export const claimPillLabel = (count: number) => `${count} to claim`

const payerReference = (expense: Expense, meId: string) => {
  const payers = expense.payers ?? []
  if (payers.length === 1) {
    return midSentenceName(payers[0].person, meId, "the payer")
  }
  if (payers.length === 0) {
    return "the payer"
  }
  return "the payers"
}

export const unclaimedSummary = (
  expense: Expense,
  meId: string
): string | null => {
  if (!isClaimChecklist(expense)) {
    return null
  }

  const unclaimed = unclaimedCount(expense)
  const total = itemsOf(expense).length
  if (unclaimed === 0) {
    return `All ${pluralize(total, "line")} claimed`
  }
  return `${unclaimed} of ${pluralize(total, "line")} unclaimed · they count toward ${payerReference(expense, meId)} until claimed`
}

export const myShareMinor = (expense: Expense, meId: string): number =>
  (expense.shares ?? [])
    .filter((share) => share.person.id === meId)
    .reduce((sum, share) => sum + share.owed_minor, 0)
