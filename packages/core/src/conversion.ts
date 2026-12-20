import { currencyPluralName } from "./currencies"
import { longDateLabel } from "./date"
import type {
  ConversionMoney,
  ConversionRate,
  ConvertedBalancesBody,
  DebtBody,
  LegBody,
  MoneyBody,
} from "./generated/model"
import { normalizeCurrency } from "./money"

const DECIMAL_PATTERN = /^([+-]?)(\d*)(?:\.(\d+))?$/

export const conversionRateText = (
  source: string,
  target: string,
  rate: string
): string | null => {
  const match = DECIMAL_PATTERN.exec(rate.trim())
  if (!match || match[1] === "-") {
    return null
  }
  const intPart = match[2] ?? ""
  const fracPart = match[3] ?? ""
  if (intPart === "" && fracPart === "") {
    return null
  }
  let digits = intPart + fracPart
  let point = intPart.length
  while (digits.startsWith("0")) {
    digits = digits.slice(1)
    point -= 1
  }
  if (digits === "" || /^0+$/.test(digits)) {
    return null
  }
  while (digits.endsWith("0")) {
    digits = digits.slice(0, -1)
  }
  const keepCount = Math.max(point, 6)
  let differs = false
  let kept = digits
  if (digits.length > keepCount) {
    const dropped = digits.slice(keepCount)
    differs = /[1-9]/.test(dropped)
    kept = digits.slice(0, keepCount)
    if (dropped[0] !== undefined && dropped[0] >= "5") {
      const chars = kept.split("")
      let carry = 1
      for (let i = chars.length - 1; i >= 0 && carry > 0; i--) {
        const value = Number(chars[i]) + carry
        chars[i] = String(value % 10)
        carry = value >= 10 ? 1 : 0
      }
      if (carry > 0) {
        chars.unshift("1")
        point += 1
      }
      kept = chars.join("")
    }
  }
  let shown: string
  if (point >= kept.length) {
    shown = kept + "0".repeat(point - kept.length)
  } else if (point > 0) {
    const fraction = kept.slice(point).replace(/0+$/, "")
    shown =
      fraction === ""
        ? kept.slice(0, point)
        : `${kept.slice(0, point)}.${fraction}`
  } else {
    const fraction = ("0".repeat(-point) + kept).replace(/0+$/, "")
    shown = `0.${fraction}`
  }
  return `1 ${source} ${differs ? "\u2248" : "="} ${shown} ${target}`
}

export const conversionRateLine = (
  rate: ConversionRate,
  target: string
): string | null => {
  const text = conversionRateText(rate.currency, target, rate.rate)
  if (text === null) {
    return null
  }
  return rate.date ? `${text} \u00b7 ${longDateLabel(rate.date)}` : text
}

export const conversionPreviewNote =
  "No money moves. Past expenses keep their currency. You can undo this."

/** True when any balance is non-zero, so a conversion should be offered. */
export const canConvertBalances = (
  balances: readonly MoneyBody[] | null | undefined
): boolean => (balances ?? []).some((balance) => balance.amount_minor !== 0)

/** The balances a group conversion moves: one money entry per group debt. */
export const debtBalances = (
  debts: readonly DebtBody[] | null | undefined
): MoneyBody[] =>
  (debts ?? []).map((debt) => ({
    amount_minor: debt.amount_minor,
    currency: debt.currency,
  }))

/** True when a non-zero balance exists and every non-zero balance is already in the given currency, compared without regard to letter case. */
export const balancesAlreadyInCurrency = (
  balances: readonly MoneyBody[] | null | undefined,
  currency: string
): boolean => {
  const target = normalizeCurrency(currency)
  const nonZero = (balances ?? []).filter(
    (balance) => balance.amount_minor !== 0
  )
  return (
    nonZero.length > 0 &&
    nonZero.every((balance) => normalizeCurrency(balance.currency) === target)
  )
}

export const conversionAlreadyInCurrencyNotice = (currency: string): string =>
  `These balances are already in ${currencyPluralName(normalizeCurrency(currency))}. Pick another currency to convert them.`

export type ConvertedAmount = {
  amountMinor: number
  currency: string
  ratesDate: string
}

export type ConversionLegScope =
  | { kind: "group"; groupName?: string }
  | { kind: "direct"; friendName: string }

export const conversionHeading = (
  scope: ConversionLegScope,
  currency: string
): string => {
  if (scope.kind === "direct") {
    return scope.friendName.trim() === ""
      ? `After converting, your balance is in ${currency}`
      : `After converting, your balance with ${scope.friendName} is in ${currency}`
  }
  return `After converting, this group holds ${currency}`
}

export const conversionActivityLine = (scope: ConversionLegScope): string => {
  if (scope.kind === "direct") {
    return scope.friendName.trim() === ""
      ? "The conversion is listed in your activity, and it can be undone there."
      : `The conversion is listed in your activity with ${scope.friendName}, and it can be undone there.`
  }
  return "The conversion is listed in the group's activity, and it can be undone there."
}

export const isDefiniteConversionRejection = (
  status: number,
  data: unknown
): boolean => {
  if (
    typeof data !== "object" ||
    data === null ||
    !("key" in data) ||
    typeof data.key !== "string" ||
    !data.key.trim() ||
    ("status" in data && data.status !== status)
  ) {
    return false
  }
  return (
    [400, 401, 403, 404, 409, 422].includes(status) ||
    (status === 503 && data.key === "rates_unavailable")
  )
}

export const conversionPreviewRateFailure = (status: number, data: unknown) => {
  if (!isDefiniteConversionRejection(status, data)) {
    return null
  }
  if (status === 503) {
    return "rates-unavailable"
  }
  return status === 422 &&
    typeof data === "object" &&
    data !== null &&
    "key" in data &&
    data.key === "invalid_currency"
    ? "missing-rate"
    : null
}

export const conversionToastMessage = (
  currency: string,
  scope?: ConversionLegScope
): string => {
  if (!scope) {
    return `Balances are in ${currency}.`
  }
  if (scope.kind === "group") {
    const group = scope.groupName?.trim()
    return `${group ? `Balances in ${group}` : "Group balances"} converted to ${currency}.`
  }
  const friend = scope.friendName.trim()
  return `Direct balance${friend ? ` with ${friend}` : ""} converted to ${currency}.`
}

export const conversionUndoDescription = (
  scope: ConversionLegScope
): string => {
  const friend = scope.kind === "direct" ? scope.friendName.trim() : ""
  const group = scope.kind === "group" ? scope.groupName?.trim() : ""
  const balance =
    scope.kind === "group"
      ? `the balances in ${group || "this group"}`
      : friend
        ? `your direct balance with ${friend}`
        : "this direct balance"

  return `This removes the conversion from ${balance}. The conversion stays in your history as undone.`
}

export type ConversionLegDirection = "owe" | "owed" | "settled"

export type ConversionLegAmount = {
  amountMinor: number
  currency: string
  direction: ConversionLegDirection
}

export const conversionDirectionLabels: Record<ConversionLegDirection, string> =
  {
    owe: "owe",
    owed: "owed",
    settled: "settled up",
  }

export const visibleConversionLegs = (
  legs: readonly LegBody[],
  meId: string,
  scope: ConversionLegScope
): LegBody[] =>
  scope.kind === "direct" && meId !== ""
    ? legs.filter((leg) => leg.person.id === meId)
    : [...legs]

export type ConversionLegText = {
  after: ConversionLegAmount
  explanation: string
  now: readonly ConversionLegAmount[]
  title: string
}

const legDirection = (amountMinor: number): ConversionLegDirection =>
  amountMinor < 0 ? "owe" : amountMinor > 0 ? "owed" : "settled"

const legAmount = (money: ConversionMoney): ConversionLegAmount => ({
  amountMinor: Math.abs(money.amount_minor),
  currency: money.currency,
  direction: legDirection(money.amount_minor),
})

const joinNames = (names: readonly string[]): string =>
  names.length <= 1
    ? (names[0] ?? "")
    : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`

type LegPhrase = {
  futureVerb: string
  object: string
  presentVerb: string
  subject: string
}

export const conversionLegText = (
  leg: LegBody,
  meId: string,
  scope: ConversionLegScope,
  historical = false
): ConversionLegText => {
  const mine = leg.person.id === meId
  const name =
    leg.person.name.trim() === "" ? "Someone" : leg.person.name.trim()
  const direct =
    scope.kind === "direct" && scope.friendName.trim() !== ""
      ? scope.friendName.trim()
      : null
  const now = (leg.from ?? []).map(legAmount)
  const after = legAmount(leg.to)
  if (historical) {
    return {
      after,
      explanation: "Amounts recorded for this conversion.",
      now,
      title: mine ? "Your balance" : `${name}’s balance`,
    }
  }

  const phraseFor = (direction: ConversionLegDirection): LegPhrase => {
    if (direction === "settled") {
      return {
        futureVerb: "will be settled up",
        object: "",
        presentVerb: mine ? "are settled up" : "is settled up",
        subject: mine && direct ? `You and ${direct}` : mine ? "You" : name,
      }
    }
    if (mine) {
      if (direct) {
        return direction === "owe"
          ? {
              futureVerb: "will owe",
              object: direct,
              presentVerb: "owe",
              subject: "You",
            }
          : {
              futureVerb: "will owe",
              object: "you",
              presentVerb: "owes",
              subject: direct,
            }
      }
      return direction === "owe"
        ? {
            futureVerb: "will owe",
            object: "",
            presentVerb: "owe",
            subject: "You",
          }
        : {
            futureVerb: "will be owed",
            object: "",
            presentVerb: "are owed",
            subject: "You",
          }
    }
    if (direct) {
      return direction === "owe"
        ? {
            futureVerb: "will owe",
            object: "you",
            presentVerb: "owes",
            subject: name,
          }
        : {
            futureVerb: "will owe",
            object: name,
            presentVerb: "owe",
            subject: "You",
          }
    }
    return direction === "owe"
      ? {
          futureVerb: "will owe",
          object: "",
          presentVerb: "owes",
          subject: name,
        }
      : {
          futureVerb: "will be owed",
          object: "",
          presentVerb: "is owed",
          subject: name,
        }
  }

  const phrase = phraseFor(after.direction)
  const title = [phrase.subject, phrase.presentVerb, phrase.object]
    .filter((part) => part !== "")
    .join(" ")
  const sources = joinNames([
    ...new Set(
      now
        .filter((part) => part.currency !== after.currency)
        .map((part) => currencyPluralName(part.currency))
    ),
  ])
  const target = currencyPluralName(after.currency)
  const insteadOf = sources === "" ? "" : ` instead of ${sources}`
  const targetOnly = now.some((part) => part.currency === after.currency)
  const mixedDirections =
    after.direction !== "settled" &&
    now.some((part) => part.direction === "owe") &&
    now.some((part) => part.direction === "owed")
  const neutralSubject = mine
    ? direct
      ? `Your balances with ${direct}`
      : "Your balances"
    : direct
      ? `${name}'s balances with you`
      : `${name}'s balances`
  const explanation = mixedDirections
    ? `${neutralSubject} in ${sources} become one balance in ${target}.`
    : `${phrase.subject} ${phrase.futureVerb}${phrase.object === "" ? "" : ` ${phrase.object}`} in ${target}${targetOnly ? " only" : insteadOf}.`

  return { after, explanation, now, title }
}

export const toConvertedAmount = (
  converted: ConvertedBalancesBody | null | undefined
): ConvertedAmount | null =>
  converted
    ? {
        amountMinor: converted.amount_minor,
        currency: converted.currency,
        ratesDate: converted.rates_date,
      }
    : null
