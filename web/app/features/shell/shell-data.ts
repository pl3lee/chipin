import type { GroupBody } from "@chipin/core/generated/model"
import type { CurrentPerson } from "~/lib/current-person"

export type ShellMe = {
  avatarUrl: string
  defaultCurrency: string
  email: string | null
  id: string
  name: string
}

export type ShellGroup = {
  id: string
  name: string
}

export type ShellData = {
  groups: ShellGroup[]
  me: ShellMe
  unreadCount: number
}

export const toShellMe = (person: CurrentPerson): ShellMe => ({
  avatarUrl: person.avatar_url,
  defaultCurrency: person.default_currency,
  email: person.email,
  id: person.id,
  name: person.name,
})

export const toShellGroups = (groups: readonly GroupBody[]): ShellGroup[] =>
  groups.map((group) => ({ id: group.id, name: group.name }))

export const buildShellData = ({
  groups,
  me,
  unreadCount,
}: {
  groups: readonly GroupBody[]
  me: ShellMe
  unreadCount: number
}): ShellData => ({
  groups: toShellGroups(groups),
  me,
  unreadCount,
})
