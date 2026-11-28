const JOIN_PATH = /\/join\/([A-Za-z0-9_-]+)/
const TOKEN_PATTERN = /^[A-Za-z0-9_-]+$/

export const inviteToken = (value: string): string | null => {
  const trimmed = value.trim()
  if (trimmed === "") {
    return null
  }

  const candidate = JOIN_PATH.exec(trimmed)?.[1] ?? trimmed
  return TOKEN_PATTERN.test(candidate) ? candidate : null
}
