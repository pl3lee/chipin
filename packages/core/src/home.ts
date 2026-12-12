import type {
  ConvertedTotalBody,
  CurrencyTotalBody,
  FriendBalanceBody,
  Person,
  SuggestionBody,
} from "@chipin/core/generated/model"

import { type ConvertedAmount, toConvertedAmount } from "./conversion"
import { outstandingBalances } from "./friend"

export type HomeFigure = {
  currency: string
  netMinor: number
  oweMinor: number
  owedMinor: number
}

export type HomeConvertedFigure = HomeFigure & { ratesDate: string }

export type HomeFigures = {
  converted: HomeConvertedFigure | null
  mixedCurrencies: boolean
  rows: HomeFigure[]
}

export type HomeBalances = {
  converted: ConvertedTotalBody | null | undefined
  totals: readonly CurrencyTotalBody[] | null | undefined
}

export type HomeGroup = {
  id: string
  name: string
}

export type HomePerson = {
  balances: HomePersonBalance[]
  converted: ConvertedAmount | null
  person: Person
  via: string[]
}

export type HomePersonBalance = {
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
    mixedCurrencies: rows.length > 1,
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

const viaByPerson = (
  suggestions: readonly SuggestionBody[] | null | undefined,
  groups: readonly HomeGroup[],
  meId: string
) => {
  const names = new Map(groups.map((group) => [group.id, group.name]))
  const via = new Map<string, string[]>()

  for (const suggestion of suggestions ?? []) {
    if (!suggestion.group_id) {
      continue
    }

    const other = suggestion.from.id === meId ? suggestion.to : suggestion.from
    const label = names.get(suggestion.group_id) ?? "Group"
    const known = via.get(other.id) ?? []
    if (!known.includes(label)) {
      via.set(other.id, [...known, label])
    }
  }

  return via
}

const magnitude = (entry: HomePerson) =>
  entry.balances.reduce(
    (sum, balance) => sum + Math.abs(balance.amountMinor),
    0
  )

export const homePeople = (
  friends: readonly FriendBalanceBody[] | null | undefined,
  suggestions: readonly SuggestionBody[] | null | undefined,
  groups: readonly HomeGroup[],
  meId: string
): HomePeople => {
  const via = viaByPerson(suggestions, groups, meId)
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
      via: via.get(friend.person.id) ?? [],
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
