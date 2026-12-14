import { formatMoney } from "./money"

type MoneyBalance = {
  amount_minor: number
  currency: string
}

type NamedPerson = {
  id: string
  name: string
}

export const canRemoveMember = (
  balances: readonly MoneyBalance[] | null | undefined
): boolean => (balances ?? []).every((balance) => balance.amount_minor === 0)

const joinAmounts = (amounts: readonly string[]): string =>
  amounts.join(" and ")

export const memberBalanceLine = (
  person: NamedPerson,
  balances: readonly MoneyBalance[] | null | undefined,
  meId: string
): string => {
  const open = (balances ?? [])
    .filter((balance) => balance.amount_minor !== 0)
    .sort((left, right) => left.currency.localeCompare(right.currency))
  if (open.length === 0) {
    return "Settled up in this group."
  }

  const owed = open
    .filter((balance) => balance.amount_minor > 0)
    .map((balance) => formatMoney(balance.amount_minor, balance.currency))
  const owes = open
    .filter((balance) => balance.amount_minor < 0)
    .map((balance) => formatMoney(-balance.amount_minor, balance.currency))
  const isMe = person.id === meId && meId !== ""
  const subject = isMe ? "You" : person.name.trim() || "Someone"
  const clauses: string[] = []
  if (owed.length > 0) {
    clauses.push(
      isMe
        ? `You are owed ${joinAmounts(owed)}`
        : `${subject} is owed ${joinAmounts(owed)}`
    )
  }
  if (owes.length > 0) {
    const verb = isMe ? "owe" : "owes"
    clauses.push(
      clauses.length > 0
        ? `${verb} ${joinAmounts(owes)}`
        : `${subject} ${verb} ${joinAmounts(owes)}`
    )
  }
  return `${clauses.join(" and ")}.`
}
