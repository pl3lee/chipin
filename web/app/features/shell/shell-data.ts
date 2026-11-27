import type { GroupBody } from "~/generated/api/model"

export type ShellMe = {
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
