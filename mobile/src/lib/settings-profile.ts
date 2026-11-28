export const MAX_PROFILE_NAME_LENGTH = 80

export const validateProfileName = (name: string): string | null => {
  const trimmed = name.trim()
  if (trimmed.length === 0) {
    return "Enter your name."
  }
  if (trimmed.length > MAX_PROFILE_NAME_LENGTH) {
    return `Keep your name under ${MAX_PROFILE_NAME_LENGTH} characters.`
  }
  return null
}

export const profileIsDirty = (
  draft: { currency: string; name: string },
  saved: { currency: string; name: string }
): boolean =>
  draft.name.trim() !== saved.name || draft.currency !== saved.currency
