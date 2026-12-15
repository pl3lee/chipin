import type { MoneyBody } from "./generated/model"
import { displayName, type NamedPerson } from "./person"

export type MemberBalancePart =
  | { type: "text"; value: string }
  | {
      amountMinor: number
      currency: string
      tone: "muted" | "owe" | "owed"
      type: "money"
    }

export const canRemoveMember = (
  balances: readonly MoneyBody[] | null | undefined
): boolean =>
  balances !== null &&
  balances !== undefined &&
  balances.every((balance) => balance.amount_minor === 0)

const moneyParts = (
  person: NamedPerson,
  balances: readonly MoneyBody[] | null | undefined,
  meId: string
): { isMe: boolean; owed: MemberBalancePart[]; owes: MemberBalancePart[] } => {
  const open = (balances ?? [])
    .filter((balance) => balance.amount_minor !== 0)
    .sort((left, right) => left.currency.localeCompare(right.currency))
  const isMe = person.id === meId && meId !== ""
  const toParts = (amounts: readonly MoneyBody[], positive: boolean) =>
    amounts.flatMap((balance, index): MemberBalancePart[] => [
      ...(index > 0 ? [{ type: "text", value: " and " } as const] : []),
      {
        amountMinor: Math.abs(balance.amount_minor),
        currency: balance.currency,
        tone: isMe ? (positive ? "owed" : "owe") : "muted",
        type: "money",
      },
    ])

  return {
    isMe,
    owed: toParts(
      open.filter((balance) => balance.amount_minor > 0),
      true
    ),
    owes: toParts(
      open.filter((balance) => balance.amount_minor < 0),
      false
    ),
  }
}

export type MemberSettleTarget =
  | { kind: "balances" }
  | { kind: "mine" }
  | { kind: "person" }

export const memberSettleTarget = (input: {
  debts:
    | readonly { from: { id: string }; to: { id: string } }[]
    | null
    | undefined
  meId: string
  memberId: string
}): MemberSettleTarget => {
  if (input.memberId === input.meId) {
    return { kind: "mine" }
  }
  const involvesMe = (input.debts ?? []).some(
    (debt) =>
      (debt.from.id === input.meId && debt.to.id === input.memberId) ||
      (debt.to.id === input.meId && debt.from.id === input.memberId)
  )
  return involvesMe ? { kind: "person" } : { kind: "balances" }
}

export const memberBalanceParts = (
  person: NamedPerson,
  balances: readonly MoneyBody[] | null | undefined,
  meId: string
): MemberBalancePart[] => {
  if (balances === null || balances === undefined) {
    return []
  }
  const { isMe, owed, owes } = moneyParts(person, balances, meId)
  if (owed.length === 0 && owes.length === 0) {
    return [{ type: "text", value: "Settled up in this group." }]
  }

  const name = displayName(person, meId)
  const parts: MemberBalancePart[] = []
  if (owed.length > 0) {
    parts.push({
      type: "text",
      value: isMe ? "You are owed " : `${name} is owed `,
    })
    parts.push(...owed)
  }
  if (owes.length > 0) {
    parts.push({
      type: "text",
      value:
        owed.length > 0
          ? isMe
            ? ", and owe "
            : ", and owes "
          : isMe
            ? "You owe "
            : `${name} owes `,
    })
    parts.push(...owes)
  }
  parts.push({ type: "text", value: "." })
  return parts
}
