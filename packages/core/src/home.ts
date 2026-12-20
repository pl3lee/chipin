import { type ConvertedAmount, toConvertedAmount } from "./conversion"
import { ratesDateLabel } from "./date"
import {
  BALANCE_SUMMARY_YOU_ARE_OWED,
  BALANCE_SUMMARY_YOU_OWE,
  type BalanceSentencePart,
  friendBalanceApproxParts,
  friendBalanceApproxSentence,
  friendBalanceRow,
  friendBalanceRowParts,
  outstandingBalances,
} from "./friend"
import type {
  ConvertedTotalBody,
  CurrencyTotalBody,
  FriendBalanceBody,
  Person,
} from "./generated/model"
import { formatMoney } from "./money"
import { convertMinorUnits } from "./rate-hint"

export type HomeFigure = {
  currency: string
  netMinor: number
  oweMinor: number
  owedMinor: number
}

export type HomeConvertedFigure = HomeFigure & { ratesDate: string }

export type HomeFigures = {
  converted: HomeConvertedFigure | null
  rows: HomeFigure[]
}

export type HomeBalances = {
  converted: ConvertedTotalBody | null | undefined
  totals: readonly CurrencyTotalBody[] | null | undefined
}

export type HomePerson = {
  balances: HomeMoney[]
  converted: ConvertedAmount | null
  person: Person
  sources: HomePersonSource[]
}

export type HomePersonSource = {
  amountMinor: number
  currency: string
  groupId: string | null
  label: string
}

type HomeSourceAmount = {
  amountMinor: number
  currency: string
  direction: "owe" | "owed"
}

type HomeSourceGroup = {
  label: string
  amounts: HomeSourceAmount[]
}

export type HomeMoney = {
  amountMinor: number
  currency: string
}

export type HomePeople = {
  active: HomePerson[]
  settled: Person[]
}

export type HomeSummaryEntry = {
  amountMinor: number
  currency: string
  direction: "owe" | "owed"
}

export type HomeStanding = "settled" | "even" | "debts"

const toFigure = (
  total: CurrencyTotalBody | ConvertedTotalBody
): HomeFigure => ({
  currency: total.currency,
  netMinor: total.net_minor,
  oweMinor: total.i_owe_minor,
  owedMinor: total.owed_to_me_minor,
})

const hasAmount = (figure: HomeFigure) =>
  figure.netMinor !== 0 || figure.oweMinor !== 0 || figure.owedMinor !== 0

export const homeFigures = (
  balances: HomeBalances | null | undefined
): HomeFigures => {
  const rows = (balances?.totals ?? []).map(toFigure).filter(hasAmount)

  const converted = balances?.converted

  return {
    converted: converted
      ? { ...toFigure(converted), ratesDate: converted.rates_date }
      : null,
    rows,
  }
}

export const homeSummary = (figures: HomeFigures): HomeSummaryEntry[] => {
  const sources = figures.converted ? [figures.converted] : figures.rows

  return sources.flatMap((figure) => [
    ...(figure.oweMinor !== 0
      ? [
          {
            amountMinor: figure.oweMinor,
            currency: figure.currency,
            direction: "owe" as const,
          },
        ]
      : []),
    ...(figure.owedMinor !== 0
      ? [
          {
            amountMinor: figure.owedMinor,
            currency: figure.currency,
            direction: "owed" as const,
          },
        ]
      : []),
  ])
}

export type HomeAmountGroup = {
  amounts: HomeMoney[]
  direction: "owe" | "owed"
}

export const HOME_SUMMARY_LABELS: Record<HomeAmountGroup["direction"], string> =
  {
    owe: BALANCE_SUMMARY_YOU_OWE,
    owed: BALANCE_SUMMARY_YOU_ARE_OWED,
  }

const groupAmounts = (
  entries: readonly HomeSummaryEntry[]
): HomeAmountGroup[] => {
  const groups = new Map<HomeSummaryEntry["direction"], HomeMoney[]>()
  for (const entry of entries) {
    const amounts = groups.get(entry.direction) ?? []
    amounts.push({
      amountMinor: entry.amountMinor,
      currency: entry.currency,
    })
    groups.set(entry.direction, amounts)
  }
  return [...groups].map(([direction, amounts]) => ({ amounts, direction }))
}

export const homeSummaryGroups = (figures: HomeFigures): HomeAmountGroup[] =>
  groupAmounts(homeSummary(figures))

export const homeNetGroups = (figures: HomeFigures): HomeAmountGroup[] => {
  const sources = figures.converted ? [figures.converted] : figures.rows
  const entries = sources.flatMap((row) =>
    row.netMinor === 0
      ? []
      : [
          {
            amountMinor: Math.abs(row.netMinor),
            currency: row.currency,
            direction: row.netMinor > 0 ? ("owed" as const) : ("owe" as const),
          },
        ]
  )
  return groupAmounts(entries)
}

const rowBalances = (entry: HomePerson) =>
  entry.balances.map((balance) => ({
    amount_minor: balance.amountMinor,
    currency: balance.currency,
  }))

export const homePersonBalanceParts = (
  entry: HomePerson
): BalanceSentencePart[] =>
  friendBalanceRowParts(rowBalances(entry), "fragment")

export const homePersonBalanceLine = (entry: HomePerson): string =>
  friendBalanceRow(rowBalances(entry), "fragment")

export const homePersonApproxParts = (
  entry: HomePerson
): BalanceSentencePart[] =>
  friendBalanceApproxParts(entry.converted, "fragment")

export const homePersonApproxLine = (entry: HomePerson): string =>
  friendBalanceApproxSentence(entry.converted, "fragment")

export type HomeConversionRateLookup = (
  sourceCurrency: string,
  targetCurrency: string
) => string | null | undefined

export type HomeConversionBreakdownRow = HomeConversionPart & {
  convertedAmountMinor: number | null
}

export type HomeConversionBreakdown = {
  currency: string
  ratesDate: string
  rows: HomeConversionBreakdownRow[]
}

export const homeConversionSourceCurrencies = (
  figures: HomeFigures
): string[] => [
  ...new Set(homeConversionParts(figures).map((part) => part.currency)),
]

export const homeConversionBreakdown = (
  figures: HomeFigures,
  rateFor: HomeConversionRateLookup
): HomeConversionBreakdown | null => {
  const converted = figures.converted
  const parts = homeConversionParts(figures)
  if (converted === null || parts.length === 0) {
    return null
  }
  return {
    currency: converted.currency,
    ratesDate: converted.ratesDate,
    rows: parts.map((part) => {
      const rate = rateFor(part.currency, converted.currency)
      return {
        ...part,
        convertedAmountMinor:
          rate === null || rate === undefined
            ? null
            : convertMinorUnits({
                amountMinor: part.amountMinor,
                currency: part.currency,
                rate,
                targetCurrency: converted.currency,
              }),
      }
    }),
  }
}

export const HOME_SOURCES_SEPARATOR = " · "

export const HOME_CONVERSION_PREFIX = "Includes "
export const HOME_CONVERSION_SEPARATOR = ", "
export const HOME_CONVERSION_SUFFIX = ", converted at today's rate."

export const homeConversionPartSeparator = (
  index: number,
  count: number
): string => {
  if (index <= 0 || count <= 1) {
    return ""
  }
  if (index < count - 1) {
    return ", "
  }
  return count === 2 ? " and " : ", and "
}

export const DIRECT_SOURCE_LABEL = "Direct"

const sourcesFor = (friend: FriendBalanceBody): HomePersonSource[] => {
  const sources: HomePersonSource[] = []
  for (const group of friend.groups ?? []) {
    for (const balance of group.balances ?? []) {
      if (balance.amount_minor === 0) {
        continue
      }
      sources.push({
        amountMinor: balance.amount_minor,
        currency: balance.currency,
        groupId: group.group_id,
        label: group.group_name?.trim() ? group.group_name : "Group",
      })
    }
  }
  for (const balance of friend.direct ?? []) {
    if (balance.amount_minor === 0) {
      continue
    }
    sources.push({
      amountMinor: balance.amount_minor,
      currency: balance.currency,
      groupId: null,
      label: DIRECT_SOURCE_LABEL,
    })
  }
  return sources.sort((left, right) => {
    const byAmount = Math.abs(right.amountMinor) - Math.abs(left.amountMinor)
    if (byAmount !== 0) {
      return byAmount
    }
    const byLabel = left.label.localeCompare(right.label)
    if (byLabel !== 0) {
      return byLabel
    }
    const byCurrency = left.currency.localeCompare(right.currency)
    if (byCurrency !== 0) {
      return byCurrency
    }
    return (left.groupId ?? "").localeCompare(right.groupId ?? "")
  })
}

const SOURCE_DIRECTION_OWED = "owes you"
const SOURCE_DIRECTION_OWE = "you owe"

const homePersonSourcesMixed = (entry: HomePerson): boolean =>
  entry.sources.some((source) => source.amountMinor > 0) &&
  entry.sources.some((source) => source.amountMinor < 0)

const homePersonSourceGroups = (entry: HomePerson): HomeSourceGroup[] => {
  const groups = new Map<string | null, HomeSourceGroup>()
  for (const source of entry.sources) {
    const group = groups.get(source.groupId) ?? {
      label: source.label,
      amounts: [],
    }
    group.amounts.push({
      amountMinor: Math.abs(source.amountMinor),
      currency: source.currency,
      direction: source.amountMinor > 0 ? "owed" : "owe",
    })
    groups.set(source.groupId, group)
  }
  return [...groups.values()]
}

export const homePersonSourceParts = (
  entry: HomePerson
): BalanceSentencePart[] => {
  const mixed = homePersonSourcesMixed(entry)
  return homePersonSourceGroups(entry).flatMap(
    ({ label, amounts }, groupIndex) => [
      ...(groupIndex > 0
        ? [{ kind: "text" as const, text: HOME_SOURCES_SEPARATOR }]
        : []),
      { kind: "text" as const, text: `${label}${mixed ? ", " : " "}` },
      ...amounts.flatMap((amount, amountIndex) => [
        ...(amountIndex > 0 ? [{ kind: "text" as const, text: " and " }] : []),
        ...(mixed
          ? [
              {
                kind: "text" as const,
                text: `${amount.direction === "owed" ? SOURCE_DIRECTION_OWED : SOURCE_DIRECTION_OWE} `,
              },
            ]
          : []),
        {
          kind: "money" as const,
          amountMinor: amount.amountMinor,
          currency: amount.currency,
          direction: amount.direction,
        },
      ]),
    ]
  )
}

export const homePersonSourcesLine = (entry: HomePerson): string =>
  homePersonSourceParts(entry)
    .map((part) =>
      part.kind === "text"
        ? part.text
        : formatMoney(part.amountMinor, part.currency)
    )
    .join("")

export const homePersonCanSettle = (entry: HomePerson): boolean =>
  entry.balances.some((balance) => balance.amountMinor < 0)

export type HomeConversionPart = HomeMoney & {
  direction: "owe" | "owed"
}

export const HOME_CONVERSION_OWED_SUFFIX = " owed to you"
export const HOME_CONVERSION_OWE_SUFFIX = " you owe"

export const homeConversionPartSuffix = (
  part: HomeConversionPart,
  parts: readonly HomeConversionPart[]
): string =>
  parts.some(
    (other) =>
      other.currency === part.currency && other.direction !== part.direction
  )
    ? part.direction === "owed"
      ? HOME_CONVERSION_OWED_SUFFIX
      : HOME_CONVERSION_OWE_SUFFIX
    : ""

export const homeConversionParts = (
  figures: HomeFigures
): HomeConversionPart[] => {
  if (!figures.converted) {
    return []
  }
  const target = figures.converted.currency
  return figures.rows.flatMap((row) => {
    if (row.currency === target) {
      return []
    }
    return [
      ...(row.owedMinor > 0
        ? [
            {
              amountMinor: row.owedMinor,
              currency: row.currency,
              direction: "owed" as const,
            },
          ]
        : []),
      ...(row.oweMinor > 0
        ? [
            {
              amountMinor: row.oweMinor,
              currency: row.currency,
              direction: "owe" as const,
            },
          ]
        : []),
    ]
  })
}

const datedConversionSuffix = (ratesDate: string): string =>
  `, converted at rates from ${ratesDateLabel(ratesDate)}.`

export const homeConversionSuffix = (figures: HomeFigures): string | null =>
  figures.converted && homeConversionParts(figures).length > 0
    ? datedConversionSuffix(figures.converted.ratesDate)
    : null

export const homeNetEstimateSentence = (
  figures: HomeFigures
): string | null => {
  const converted = figures.converted
  if (!converted || homeConversionParts(figures).length === 0) {
    return null
  }

  const prefix = `Estimated total in ${converted.currency}.`
  if (converted.netMinor === 0) {
    return `${prefix} Overall, you are even.`
  }

  const amount = formatMoney(Math.abs(converted.netMinor), converted.currency)
  const direction = converted.netMinor > 0 ? "You are owed" : "You owe"
  return `${prefix} ${direction} ${amount}.`
}

const conversionLine = (
  figures: HomeFigures,
  suffix: string
): string | null => {
  const parts = homeConversionParts(figures)
  if (parts.length === 0) {
    return null
  }
  const listed = parts
    .map(
      (part, index) =>
        homeConversionPartSeparator(index, parts.length) +
        formatMoney(part.amountMinor, part.currency) +
        homeConversionPartSuffix(part, parts)
    )
    .join("")
  return HOME_CONVERSION_PREFIX + listed + suffix
}

export const homeConversionLine = (figures: HomeFigures): string | null =>
  conversionLine(figures, HOME_CONVERSION_SUFFIX)

export const homeDatedConversionLine = (figures: HomeFigures): string | null =>
  figures.converted
    ? conversionLine(
        figures,
        datedConversionSuffix(figures.converted.ratesDate)
      )
    : null

const magnitude = (entry: HomePerson) =>
  entry.balances.reduce(
    (sum, balance) => sum + Math.abs(balance.amountMinor),
    0
  )

export const homePeople = (
  friends: readonly FriendBalanceBody[] | null | undefined
): HomePeople => {
  const active: HomePerson[] = []
  const settled: Person[] = []

  for (const friend of friends ?? []) {
    const balances = outstandingBalances(friend.balances).map((balance) => ({
      amountMinor: balance.amount_minor,
      currency: balance.currency,
    }))
    if (balances.length === 0) {
      settled.push(friend.person)
      continue
    }
    active.push({
      balances,
      converted: toConvertedAmount(friend.converted),
      person: friend.person,
      sources: sourcesFor(friend),
    })
  }

  return {
    active: active.sort((left, right) => magnitude(right) - magnitude(left)),
    settled: settled.sort((left, right) => left.name.localeCompare(right.name)),
  }
}

// "settled" means nobody carries a balance; "even" means balances exist but
// they cancel out, so there is no net direction to report.
export const homeStanding = (
  figures: HomeFigures,
  people: HomePeople
): HomeStanding => {
  if (people.active.length === 0) {
    return "settled"
  }

  const netIsZero = figures.converted
    ? figures.converted.netMinor === 0
    : figures.rows.every((row) => row.netMinor === 0)

  return netIsZero ? "even" : "debts"
}
