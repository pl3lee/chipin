import type { Expense, Person } from "./generated/model"

export type NamedPerson = {
  id: string
  name: string
}

export const displayName = (
  person: NamedPerson | null | undefined,
  meId: string,
  fallback = "Someone"
): string => {
  if (!person) {
    return fallback
  }

  if (person.id === meId) {
    return "You"
  }

  const name = person.name.trim()
  return name === "" ? fallback : name
}

export const isSignInMethodsUnavailable = (error: unknown): boolean => {
  if (typeof error !== "object" || error === null) {
    return false
  }
  const { data, status } = error as { data?: unknown; status?: unknown }
  return (
    status === 403 &&
    typeof data === "object" &&
    data !== null &&
    "key" in data &&
    data.key === "not_available"
  )
}

export const PLACEHOLDER_STATUS_LABEL = "Placeholder · not signed up yet"

/** The server refuses a reminder for a deleted person. */
export const canRemind = (person: { is_deleted: boolean }): boolean =>
  !person.is_deleted

export const personAccessibleName = (person: {
  is_placeholder: boolean
  name: string
}): string => {
  const name = person.name.trim()
  const label = name === "" ? "Someone" : name
  return person.is_placeholder ? `${label}, not signed up yet` : label
}

export const midSentenceName = (
  person: NamedPerson | null | undefined,
  meId: string,
  fallback = "someone"
): string => {
  const name = displayName(person, meId, fallback)
  return name === "You" ? "you" : name
}

export type EditorPerson = {
  email: string | null
  id: string
  isDeleted: boolean
  isPlaceholder: boolean
  name: string
}

export const toEditorPerson = (person: Person): EditorPerson => ({
  email: person.email ?? null,
  id: person.id,
  isDeleted: person.is_deleted,
  isPlaceholder: person.is_placeholder,
  name: person.name,
})

/** The directory an edit needs: a deleted person can still be on an expense that shares no group with the viewer, and search leaves them out. */
export const expensePeople = (expense: Expense): EditorPerson[] => {
  const map: Record<string, EditorPerson> = {}
  const add = (person: Person) => {
    map[person.id] = toEditorPerson(person)
  }
  for (const payer of expense.payers ?? []) {
    add(payer.person)
  }
  for (const share of expense.shares ?? []) {
    add(share.person)
  }
  add(expense.created_by)
  add(expense.updated_by)

  return Object.values(map)
}
