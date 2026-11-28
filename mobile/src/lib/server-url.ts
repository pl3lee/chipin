export type NormalizedServerUrl = {
  insecure: boolean
  origin: string
}

export type ServerUrlErrorCode = "empty" | "invalid" | "unsupported_protocol"

export class ServerUrlError extends Error {
  readonly code: ServerUrlErrorCode

  constructor(code: ServerUrlErrorCode, message: string) {
    super(message)
    this.name = "ServerUrlError"
    this.code = code
  }
}

const SCHEME_PATTERN = /^[a-z][a-z0-9+.-]*:\/\//i

// Accepts what people actually paste: a bare host, a full origin, or a URL to
// a page on the server. The app always talks to the origin, never a path.
export const normalizeServerUrl = (input: string): NormalizedServerUrl => {
  const trimmed = input.trim()
  if (trimmed === "") {
    throw new ServerUrlError("empty", "Enter your server's address.")
  }

  const candidate = SCHEME_PATTERN.test(trimmed)
    ? trimmed
    : `https://${trimmed}`

  let url: URL
  try {
    url = new URL(candidate)
  } catch {
    throw new ServerUrlError("invalid", "That address does not look right.")
  }

  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new ServerUrlError(
      "unsupported_protocol",
      "Use an https:// or http:// address."
    )
  }

  if (url.hostname === "" || url.username !== "" || url.password !== "") {
    throw new ServerUrlError("invalid", "That address does not look right.")
  }

  return {
    insecure: url.protocol === "http:",
    origin: url.origin,
  }
}

export const serverHost = (origin: string): string => {
  try {
    return new URL(origin).host
  } catch {
    return origin
  }
}
