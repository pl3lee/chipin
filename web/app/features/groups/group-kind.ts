import { Heart, House, type LucideIcon, Plane, UsersRound } from "lucide-react"

export type GroupKind = "home" | "trip" | "couple" | "other"

export type GroupKindDefinition = {
  id: GroupKind
  label: string
  hint: string
  icon: LucideIcon
}

export const GROUP_KINDS: readonly GroupKindDefinition[] = [
  {
    hint: "Rent, bills and shared living",
    icon: House,
    id: "home",
    label: "Household",
  },
  {
    hint: "Travel, holidays and weekends away",
    icon: Plane,
    id: "trip",
    label: "Trip",
  },
  {
    hint: "Two people sharing everything",
    icon: Heart,
    id: "couple",
    label: "Couple",
  },
  {
    hint: "Anything that does not fit the rest",
    icon: UsersRound,
    id: "other",
    label: "Other",
  },
]

export const DEFAULT_GROUP_KIND: GroupKind = "home"

export const isGroupKind = (value: string): value is GroupKind =>
  GROUP_KINDS.some((kind) => kind.id === value)

export const groupKind = (value: string): GroupKindDefinition =>
  GROUP_KINDS.find((kind) => kind.id === value) ??
  GROUP_KINDS[GROUP_KINDS.length - 1]
