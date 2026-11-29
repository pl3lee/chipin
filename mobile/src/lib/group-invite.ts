const JOIN_PATH = /\/join\/([A-Za-z0-9_-]+)/
const JOIN_SEGMENT = "/join/"
const TOKEN_PATTERN = /^[A-Za-z0-9_-]+$/

export const inviteToken = (value: string): string | null => {
  const trimmed = value.trim()
  if (trimmed === "") {
    return null
  }

  const candidate = JOIN_PATH.exec(trimmed)?.[1] ?? trimmed
  return TOKEN_PATTERN.test(candidate) ? candidate : null
}

// A server address is not an invite, even when it is a bare word like
// "localhost", so only a /join/ link yields a token here.
export const inviteTokenFromUrl = (value: string): string | null =>
  value.includes(JOIN_SEGMENT) ? inviteToken(value) : null
