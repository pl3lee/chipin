import type { Person } from "@/generated/api/model"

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

// shortName is the name a sentence uses: the first word, except for a deleted
// person, whose whole label reads as one name.
export const shortName = (person: {
  is_deleted: boolean
  name: string
}): string => {
  const name = person.name.trim()
  if (person.is_deleted) {
    return name
  }
  return name.split(/\s+/)[0] || name
}

export const midSentenceName = (
  person: NamedPerson | null | undefined,
  meId: string,
  fallback = "someone"
): string => {
  const name = displayName(person, meId, fallback)
  return name === "You" ? "you" : name
}

// EditorPerson is the person shape the expense editor works with.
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
