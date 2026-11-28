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

export const midSentenceName = (
  person: NamedPerson | null | undefined,
  meId: string,
  fallback = "someone"
): string => {
  const name = displayName(person, meId, fallback)
  return name === "You" ? "you" : name
}
