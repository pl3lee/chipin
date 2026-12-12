export type MemberWeight = {
  personId: string
  weight: number
}

export type WeightPreview = {
  percent: number
  personId: string
  weight: number
}

const WEIGHT_PATTERN = /^\d+$/
export const MAX_DEFAULT_WEIGHT = 100

export const parseWeight = (value: string): number | null => {
  const trimmed = value.trim()
  if (!WEIGHT_PATTERN.test(trimmed)) {
    return null
  }

  const weight = Number.parseInt(trimmed, 10)
  if (weight < 1 || weight > MAX_DEFAULT_WEIGHT) {
    return null
  }

  return weight
}

export const weightPreview = (
  weights: readonly MemberWeight[]
): WeightPreview[] => {
  const total = weights.reduce(
    (sum, entry) => sum + (entry.weight > 0 ? entry.weight : 0),
    0
  )

  return weights.map((entry) => ({
    percent: total > 0 ? (Math.max(entry.weight, 0) / total) * 100 : 0,
    personId: entry.personId,
    weight: entry.weight,
  }))
}

export const formatPercent = (percent: number): string => {
  const rounded = Math.round(percent * 10) / 10
  const hasFraction = rounded % 1 !== 0

  return `${rounded.toFixed(hasFraction ? 1 : 0)}%`
}

export const equalWeights = (personIds: readonly string[]): MemberWeight[] =>
  personIds.map((personId) => ({ personId, weight: 1 }))

export type DefaultWeightRow<T> = {
  member: T
  weight: number
}

/**
 * Rows for live members only. A null default weight means an
 * equal-split group, so it reads as one.
 */
export const defaultWeightRows = <
  T extends {
    default_weight: number | null
    id: string
    is_deleted: boolean
  },
>(
  members: readonly T[]
): DefaultWeightRow<T>[] =>
  members
    .filter((member) => !member.is_deleted)
    .map((member) => ({ member, weight: member.default_weight ?? 1 }))

export const weightsDiffer = (
  left: readonly MemberWeight[],
  right: readonly MemberWeight[]
): boolean =>
  left.length !== right.length ||
  left.some(
    (entry, index) =>
      entry.personId !== right[index]?.personId ||
      entry.weight !== right[index]?.weight
  )

export const isEqualSplit = (weights: readonly MemberWeight[]): boolean =>
  weights.every((entry) => entry.weight === weights[0]?.weight)
