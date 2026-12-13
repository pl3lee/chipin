import { currencyPluralName } from "./currencies"
import type {
  ConversionMoney,
  ConvertedBalancesBody,
  LegBody,
} from "./generated/model"

export const conversionRateText = (
  source: string,
  target: string,
  rate: string
): string | null => {
  const value = Number(rate)
  if (!Number.isFinite(value) || value <= 0) {
    return null
  }
  const trimmed = value.toFixed(6).replace(/\.?0+$/, "")
  return `1 ${source} = ${trimmed} ${target}`
}

export const conversionPreviewNote =
  "No money moves. Past expenses keep their currency. You can undo this."

export type ConvertedAmount = {
  amountMinor: number
  currency: string
  ratesDate: string
}

export type ConversionLegScope =
  | { kind: "group" }
  | { kind: "direct"; friendName: string }

export type ConversionLegDirection = "owe" | "owed" | "settled"

export type ConversionLegAmount = {
  amountMinor: number
  currency: string
  direction: ConversionLegDirection
}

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

export const conversionLegText = (
  leg: LegBody,
  meId: string,
  scope: ConversionLegScope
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
  const titleDirection = now[0]?.direction ?? after.direction

  const titleFor = (direction: ConversionLegDirection): string => {
    if (direction === "settled") {
      if (mine && direct) {
        return `You and ${direct} are settled up`
      }
      return mine ? "You are settled up" : `${name} is settled up`
    }
    if (mine) {
      if (direct) {
        return direction === "owe" ? `You owe ${direct}` : `${direct} owes you`
      }
      return direction === "owe" ? "You owe" : "You are owed"
    }
    if (direct) {
      return direction === "owe" ? `${name} owes you` : `You owe ${name}`
    }
    return direction === "owe" ? `${name} owes` : `${name} is owed`
  }

  const sources = joinNames([
    ...new Set(
      now
        .filter((part) => part.currency !== after.currency)
        .map((part) => currencyPluralName(part.currency))
    ),
  ])
  const target = currencyPluralName(after.currency)
  const insteadOf = sources === "" ? "" : ` instead of ${sources}`
  const futureFor = (direction: ConversionLegDirection): string => {
    if (direction === "settled") {
      const subject = mine ? "You" : name
      return `${subject} will be settled up in ${target}${insteadOf}.`
    }
    if (mine) {
      if (direct) {
        return direction === "owe"
          ? `You will owe ${direct} in ${target}${insteadOf}.`
          : `${direct} will owe you in ${target}${insteadOf}.`
      }
      return direction === "owe"
        ? `You will owe in ${target}${insteadOf}.`
        : `You will be owed in ${target}${insteadOf}.`
    }
    if (direct) {
      return direction === "owe"
        ? `${name} will owe you in ${target}${insteadOf}.`
        : `You will owe ${name} in ${target}${insteadOf}.`
    }
    return direction === "owe"
      ? `${name} will owe in ${target}${insteadOf}.`
      : `${name} will be owed in ${target}${insteadOf}.`
  }

  return {
    after,
    explanation: futureFor(after.direction),
    now,
    title: titleFor(titleDirection),
  }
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
