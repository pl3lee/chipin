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
  let text = value.toPrecision(6)
  if (text.includes("e")) {
    text = value.toFixed(20)
  }
  const trimmed = text.replace(/\.?0+$/, "")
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

export const conversionToastMessage = (currency: string): string =>
  `Balances are in ${currency}.`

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
  const mixedDirections =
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
    : `${phrase.subject} ${phrase.futureVerb}${phrase.object === "" ? "" : ` ${phrase.object}`} in ${target}${insteadOf}.`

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
