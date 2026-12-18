export type GroupKind = "home" | "trip" | "couple" | "other"

export type GroupKindDefinition = {
  id: GroupKind
  label: string
  hint: string
}

export const GROUP_KINDS: readonly GroupKindDefinition[] = [
  { hint: "Rent, bills and shared living", id: "home", label: "Household" },
  { hint: "Travel, holidays and weekends away", id: "trip", label: "Trip" },
  { hint: "Two people sharing everything", id: "couple", label: "Couple" },
  { hint: "Anything that does not fit the rest", id: "other", label: "Other" },
]

export const DEFAULT_GROUP_KIND: GroupKind = "home"
const FALLBACK_GROUP_KIND = GROUP_KINDS[3]!

export const isGroupKind = (value: string): value is GroupKind =>
  GROUP_KINDS.some((kind) => kind.id === value)

export const groupKind = (value: string): GroupKindDefinition =>
  GROUP_KINDS.find((kind) => kind.id === value) ?? FALLBACK_GROUP_KIND
