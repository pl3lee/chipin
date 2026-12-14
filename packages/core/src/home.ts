import { type ConvertedAmount, toConvertedAmount } from "./conversion"
import { outstandingBalances } from "./friend"
import type {
  ConvertedTotalBody,
  CurrencyTotalBody,
  FriendBalanceBody,
  Person,
  SuggestionBody,
} from "./generated/model"
import { formatMoney } from "./money"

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
  sources: HomePersonSource[]
  via: string[]
}

export type HomePersonSource = {
  amountMinor: number
  currency: string
  label: string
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

const sourcesByPerson = (
  suggestions: readonly SuggestionBody[] | null | undefined,
  groups: readonly HomeGroup[],
  meId: string
) => {
  const names = new Map(groups.map((group) => [group.id, group.name]))
  const byPerson = new Map<string, HomePersonSource[]>()

  for (const suggestion of suggestions ?? []) {
    const fromMe = suggestion.from.id === meId
    if (!fromMe && suggestion.to.id !== meId) {
      continue
    }
    const other = fromMe ? suggestion.to : suggestion.from
    const label = suggestion.group_id
      ? (names.get(suggestion.group_id) ?? "Group")
      : "Direct"
    const signed = fromMe ? -suggestion.amount_minor : suggestion.amount_minor
    const known = byPerson.get(other.id) ?? []
    const at = known.findIndex(
      (source) =>
        source.label === label && source.currency === suggestion.currency
    )
    const existing = at >= 0 ? known[at] : undefined
    if (existing) {
      known[at] = { ...existing, amountMinor: existing.amountMinor + signed }
    } else {
      known.push({
        amountMinor: signed,
        currency: suggestion.currency,
        label,
      })
    }
    byPerson.set(other.id, known)
  }

  for (const [personId, sources] of byPerson) {
    byPerson.set(
      personId,
      sources.filter((source) => source.amountMinor !== 0)
    )
  }

  return byPerson
}

export const homePersonSourcesLine = (entry: HomePerson): string =>
  entry.sources
    .map(
      (source) =>
        `${source.label} ${formatMoney(Math.abs(source.amountMinor), source.currency)}`
    )
    .join(" · ")

export const homeConversionParts = (
  figures: HomeFigures
): HomePersonBalance[] => {
  if (!figures.converted) {
    return []
  }
  const target = figures.converted.currency
  return figures.rows
    .filter((row) => row.currency !== target && row.netMinor !== 0)
    .map((row) => ({
      amountMinor: Math.abs(row.netMinor),
      currency: row.currency,
    }))
}

export const homeConversionLine = (figures: HomeFigures): string | null => {
  const parts = homeConversionParts(figures)
  if (parts.length === 0) {
    return null
  }
  const listed = parts
    .map((part) => formatMoney(part.amountMinor, part.currency))
    .join(" and ")
  return `Includes ${listed} converted at today's rate`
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
  const sources = sourcesByPerson(suggestions, groups, meId)
  const active: HomePerson[] = []
  const settled: Person[] = []

  for (const friend of friends ?? []) {
    const personSources = sources.get(friend.person.id) ?? []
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
      sources: personSources,
      via: [...new Set(personSources.map((source) => source.label))],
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
