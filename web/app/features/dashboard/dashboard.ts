import {
  type ConvertedAmount,
  toConvertedAmount,
} from "~/features/conversion/conversion"
import type { ShellGroup } from "~/features/shell/shell-data"
import type {
  ConvertedTotalBody,
  CurrencyTotalBody,
  FriendBalanceBody,
  MoneyBody,
  Person,
  SuggestionBody,
} from "~/generated/api/model"

export type HomeFigure = {
  currency: string
  netMinor: number
  oweMinor: number
  owedMinor: number
}

export type HomeFigures = {
  converted: HomeFigure | null
  mixedCurrencies: boolean
  rows: HomeFigure[]
}

export type HomeBalances = {
  converted: ConvertedTotalBody | null
  totals: readonly CurrencyTotalBody[] | null
}

export type HomePerson = {
  balances: MoneyBody[]
  converted: ConvertedAmount | null
  person: Person
  via: string[]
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

  return {
    converted: balances?.converted ? toFigure(balances.converted) : null,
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

const outstandingBalances = (
  balances: readonly MoneyBody[] | null | undefined
) => (balances ?? []).filter((balance) => balance.amount_minor !== 0)

const groupLabels = (groups: readonly ShellGroup[]) =>
  new Map(groups.map((group) => [group.id, group.name]))

const viaByPerson = (
  suggestions: readonly SuggestionBody[] | null | undefined,
  groups: readonly ShellGroup[],
  meId: string
) => {
  const names = groupLabels(groups)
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

export const homePeople = (
  friends: readonly FriendBalanceBody[] | null | undefined,
  suggestions: readonly SuggestionBody[] | null | undefined,
  groups: readonly ShellGroup[],
  meId: string
): HomePeople => {
  const via = viaByPerson(suggestions, groups, meId)
  const active: HomePerson[] = []
  const settled: Person[] = []

  for (const friend of friends ?? []) {
    const balances = outstandingBalances(friend.balances)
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

  const magnitude = (entry: HomePerson) =>
    entry.balances.reduce(
      (sum, balance) => sum + Math.abs(balance.amount_minor),
      0
    )

  return {
    active: active.sort((left, right) => magnitude(right) - magnitude(left)),
    settled: settled.sort((left, right) => left.name.localeCompare(right.name)),
  }
}

export type HomeStanding = "settled" | "even" | "debts"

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
