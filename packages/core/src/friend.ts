import { type ConvertedAmount, toConvertedAmount } from "./conversion"
import type {
  FriendBalanceBody,
  FriendBalanceResponseBody,
  MoneyBody,
} from "./generated/model"
import { formatMoney } from "./money"

export type FriendBalanceLine = {
  balances: MoneyBody[]
  converted: ConvertedAmount | null
  groupId: string | null
  groupName: string | null
}

export type FriendBalanceClaim = {
  amountMinor: number
  currency: string
  direction: "owe" | "owed"
}

// friendShortName is the name a balance sentence uses: the first word of the
// name, except for a deleted person, whose whole label reads as one name.
export const friendShortName = (person: {
  is_deleted: boolean
  name: string
}): string => {
  const name = person.name.trim()
  if (person.is_deleted) {
    return name
  }
  return name.split(/\s+/)[0] || name
}

export const outstandingBalances = (
  balances: readonly MoneyBody[] | null | undefined
): MoneyBody[] =>
  (balances ?? []).filter((balance) => balance.amount_minor !== 0)

export const partitionOriginalBalances = <
  Balance extends { amount_minor: number },
>(
  balances: readonly Balance[] | null | undefined
) => {
  const owed: Balance[] = []
  const owe: Balance[] = []
  for (const balance of balances ?? []) {
    if (balance.amount_minor > 0) {
      owed.push(balance)
    } else if (balance.amount_minor < 0) {
      owe.push(balance)
    }
  }
  return [
    { direction: "owed" as const, balances: owed },
    { direction: "owe" as const, balances: owe },
  ].filter((group) => group.balances.length > 0)
}

export const friendBalanceClaims = (
  balances: readonly MoneyBody[] | null | undefined
): FriendBalanceClaim[] =>
  partitionOriginalBalances(balances).flatMap(({ balances, direction }) =>
    balances.map((balance) => ({
      amountMinor: balance.amount_minor,
      currency: balance.currency,
      direction,
    }))
  )

export type BalanceSentencePart =
  | { kind: "text"; text: string }
  | {
      amountMinor: number
      currency: string
      direction: "owe" | "owed"
      kind: "money"
    }

export const BALANCE_OWES_YOU = "Owes you"
export const BALANCE_YOU_OWE = "You owe"
export const BALANCE_SETTLED = "Settled"
export const BALANCE_MIXED = "Mixed balances"
export const BALANCE_STATUS_YOU_ARE_OWED = "You are owed"
export const BALANCE_STATUS_YOU_OWE = "You owe"
export const BALANCE_STATUS_SETTLED_UP = "Settled up"
export const BALANCE_SUMMARY_YOU_ARE_OWED = "you are owed"
export const BALANCE_SUMMARY_YOU_OWE = "you owe"
export const BALANCE_FRAGMENT_OWES_YOU = "owes you"
export const BALANCE_FRAGMENT_YOU_OWE = "you owe"
export const BALANCE_YOU_ARE_SETTLED_UP = "You are settled up"

const claimAmountParts = (
  claims: readonly FriendBalanceClaim[]
): BalanceSentencePart[] =>
  claims.flatMap((claim, index): BalanceSentencePart[] => [
    ...(index > 0 ? [{ kind: "text", text: " and " } as const] : []),
    {
      amountMinor: Math.abs(claim.amountMinor),
      currency: claim.currency,
      direction: claim.direction,
      kind: "money",
    },
  ])

const sentencePartsText = (parts: readonly BalanceSentencePart[]): string =>
  parts
    .map((part) =>
      part.kind === "text"
        ? part.text
        : formatMoney(part.amountMinor, part.currency)
    )
    .join("")

export const friendBalanceSentenceParts = (
  name: string,
  balances: readonly MoneyBody[] | null | undefined,
  fullName?: string
): BalanceSentencePart[] => {
  const claims = friendBalanceClaims(balances)
  const trimmed = name.trim()
  const settledName = fullName?.trim() || trimmed
  const them = trimmed || "them"

  if (claims.length === 0) {
    return [
      {
        kind: "text",
        text: settledName
          ? `You are all settled up with ${settledName}.`
          : "You are all settled up.",
      },
    ]
  }

  const owed = claims.filter((claim) => claim.direction === "owed")
  const owe = claims.filter((claim) => claim.direction === "owe")
  const parts: BalanceSentencePart[] = []

  if (owed.length > 0) {
    parts.push({
      kind: "text",
      text: trimmed
        ? `${trimmed} ${BALANCE_FRAGMENT_OWES_YOU} `
        : `They ${BALANCE_FRAGMENT_OWES_YOU} `,
    })
    parts.push(...claimAmountParts(owed))
  }
  if (owe.length > 0) {
    parts.push({
      kind: "text",
      text:
        owed.length > 0
          ? `, and ${BALANCE_FRAGMENT_YOU_OWE} ${them} `
          : `${BALANCE_STATUS_YOU_OWE} ${them} `,
    })
    parts.push(...claimAmountParts(owe))
  }

  return parts
}

export const friendBalanceSentence = (
  name: string,
  balances: readonly MoneyBody[] | null | undefined,
  fullName?: string
): string =>
  sentencePartsText(friendBalanceSentenceParts(name, balances, fullName))

export const friendBalanceRowParts = (
  balances: readonly MoneyBody[] | null | undefined,
  style: "fragment" | "sentence" = "sentence"
): BalanceSentencePart[] => {
  const claims = friendBalanceClaims(balances)
  if (claims.length === 0) {
    return [{ kind: "text", text: BALANCE_STATUS_SETTLED_UP }]
  }

  const owed = claims.filter((claim) => claim.direction === "owed")
  const owe = claims.filter((claim) => claim.direction === "owe")
  const parts: BalanceSentencePart[] = []

  if (owed.length > 0) {
    const label =
      style === "sentence"
        ? BALANCE_STATUS_YOU_ARE_OWED
        : BALANCE_FRAGMENT_OWES_YOU
    parts.push({ kind: "text", text: `${label} ` })
    parts.push(...claimAmountParts(owed))
  }
  if (owe.length > 0) {
    const label =
      owed.length > 0
        ? BALANCE_FRAGMENT_YOU_OWE
        : style === "sentence"
          ? BALANCE_STATUS_YOU_OWE
          : BALANCE_FRAGMENT_YOU_OWE
    parts.push({
      kind: "text",
      text: owed.length > 0 ? `, and ${label} ` : `${label} `,
    })
    parts.push(...claimAmountParts(owe))
  }

  return parts
}

export const friendBalanceRow = (
  balances: readonly MoneyBody[] | null | undefined,
  style: "fragment" | "sentence" = "sentence"
): string => sentencePartsText(friendBalanceRowParts(balances, style))

export const friendBalanceApproxParts = (
  converted: ConvertedAmount | null | undefined,
  style: "fragment" | "sentence" = "fragment"
): BalanceSentencePart[] => {
  if (!converted || converted.amountMinor === 0) {
    return []
  }
  const owed = converted.amountMinor > 0
  const direction = owed ? "owed" : "owe"
  const label =
    style === "sentence"
      ? owed
        ? BALANCE_SUMMARY_YOU_ARE_OWED
        : BALANCE_SUMMARY_YOU_OWE
      : owed
        ? BALANCE_FRAGMENT_OWES_YOU
        : BALANCE_FRAGMENT_YOU_OWE
  return [
    { kind: "text", text: `≈ ${label} ` },
    {
      amountMinor: Math.abs(converted.amountMinor),
      currency: converted.currency,
      direction,
      kind: "money",
    },
  ]
}

export const friendBalanceApproxSentence = (
  converted: ConvertedAmount | null | undefined,
  style: "fragment" | "sentence" = "fragment"
): string => sentencePartsText(friendBalanceApproxParts(converted, style))

export type FriendBalanceDirection = "owed" | "owe" | "settled"

// Returns "owed" when they owe me in any currency, even if I owe them in another.
export const friendBalanceDirection = (
  balances: readonly MoneyBody[] | null | undefined
): FriendBalanceDirection =>
  partitionOriginalBalances(balances)[0]?.direction ?? "settled"

export type FriendRemindAmount = {
  amountMinor: number
  currency: string
}

export const friendRemindAmounts = (
  balances: readonly MoneyBody[] | null | undefined
): FriendRemindAmount[] =>
  friendBalanceClaims(balances)
    .filter((claim) => claim.direction === "owed")
    .map((claim) => ({
      amountMinor: claim.amountMinor,
      currency: claim.currency,
    }))

export type FriendRemindLabelPart =
  | { kind: "text"; text: string }
  | { amountMinor: number; currency: string; kind: "money" }

export const friendRemindLabelParts = (
  name: string,
  balances: readonly MoneyBody[] | null | undefined
): FriendRemindLabelPart[] => {
  const amounts = friendRemindAmounts(balances)
  if (amounts.length === 0) {
    return []
  }
  const parts: FriendRemindLabelPart[] = [
    { kind: "text", text: `Remind ${name} about ` },
  ]
  amounts.forEach((amount, index) => {
    if (index > 0) {
      parts.push({
        kind: "text",
        text: index === amounts.length - 1 ? " and " : ", ",
      })
    }
    parts.push({
      amountMinor: amount.amountMinor,
      currency: amount.currency,
      kind: "money",
    })
  })
  return parts
}

export const friendRemindLabel = (
  name: string,
  balances: readonly MoneyBody[] | null | undefined
): string | null => {
  const parts = friendRemindLabelParts(name, balances)
  if (parts.length === 0) {
    return null
  }
  return parts
    .map((part) =>
      part.kind === "text"
        ? part.text
        : formatMoney(part.amountMinor, part.currency)
    )
    .join("")
}

export type FriendSectionRow<Friend> = {
  balanceLine: FriendBalanceBody | undefined
  friend: Friend
}

export type FriendSectionDirection = FriendBalanceDirection | "mixed"

export type FriendSection<Friend> = {
  direction: FriendSectionDirection
  rows: FriendSectionRow<Friend>[]
  title: string
}

// A friend without a balance line counts as settled.
export const friendSections = <Friend extends { id: string }>(
  friends: readonly Friend[],
  balances: readonly FriendBalanceBody[]
): FriendSection<Friend>[] => {
  const balancesByPerson = new Map(
    balances.map((line) => [line.person.id, line])
  )
  const sections: ReadonlyArray<{
    direction: FriendSectionDirection
    title: string
  }> = [
    { direction: "owed", title: BALANCE_OWES_YOU },
    { direction: "owe", title: BALANCE_YOU_OWE },
    { direction: "mixed", title: BALANCE_MIXED },
    { direction: "settled", title: BALANCE_SETTLED },
  ]
  const rows: Record<FriendSectionDirection, FriendSectionRow<Friend>[]> = {
    mixed: [],
    owe: [],
    owed: [],
    settled: [],
  }
  for (const friend of friends) {
    const balanceLine = balancesByPerson.get(friend.id)
    const groups = partitionOriginalBalances(balanceLine?.balances)
    const direction =
      groups.length === 2 ? "mixed" : (groups[0]?.direction ?? "settled")
    rows[direction].push({ balanceLine, friend })
  }
  return sections
    .map((section) => ({ ...section, rows: rows[section.direction] }))
    .filter((section) => section.rows.length > 0)
}

export const friendSeeAllExpensesLabel = "See all expenses"

export const friendHistoryHasMore = (
  history: { next_cursor?: string | null } | null | undefined
): boolean => Boolean(history?.next_cursor)

export const friendBalanceLines = (
  body: FriendBalanceResponseBody
): FriendBalanceLine[] => {
  const lines = (body.groups ?? []).map((group) => ({
    balances: outstandingBalances(group.balances),
    converted: toConvertedAmount(group.converted),
    groupId: group.group_id,
    groupName: group.group_name,
  }))
  const direct = outstandingBalances(body.direct)

  return [
    ...lines.filter((line) => line.balances.length > 0),
    { balances: direct, converted: null, groupId: null, groupName: null },
  ].filter((line) => line.balances.length > 0)
}
