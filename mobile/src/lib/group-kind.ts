export type GroupKind = "home" | "trip" | "couple" | "other"

export type GroupKindDefinition = {
  hint: string
  id: GroupKind
  label: string
}

const OTHER_KIND: GroupKindDefinition = {
  hint: "Anything that does not fit the rest",
  id: "other",
  label: "Other",
}

export const GROUP_KINDS: readonly GroupKindDefinition[] = [
  { hint: "Rent, bills and shared living", id: "home", label: "Household" },
  { hint: "Travel, holidays and weekends away", id: "trip", label: "Trip" },
  { hint: "Two people sharing everything", id: "couple", label: "Couple" },
  OTHER_KIND,
]

export const DEFAULT_GROUP_KIND: GroupKind = "home"

export const isGroupKind = (value: string): value is GroupKind =>
  GROUP_KINDS.some((kind) => kind.id === value)

export const groupKind = (value: string): GroupKindDefinition =>
  GROUP_KINDS.find((kind) => kind.id === value) ?? OTHER_KIND
