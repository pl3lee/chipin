export type NormalizedServerUrl = {
  insecure: boolean
  origin: string
}

export type ServerUrlErrorCode =
  | "empty"
  | "insecure_http"
  | "invalid"
  | "unsupported_protocol"

export class ServerUrlError extends Error {
  readonly code: ServerUrlErrorCode

  constructor(code: ServerUrlErrorCode, message: string) {
    super(message)
    this.name = "ServerUrlError"
    this.code = code
  }
}

const SCHEME_PATTERN = /^[a-z][a-z0-9+.-]*:\/\//i

// Plain http is only allowed towards the device itself: the emulator's host
// loopback and the two loopback names, or a name on the local network.
const LOCAL_HTTP_HOSTS = new Set(["10.0.2.2", "127.0.0.1", "localhost"])

export const USE_HTTPS_MESSAGE =
  "Use an https:// address. Plain http is allowed only for servers on this device."

const HOST_LABEL =
  /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$/i

const isValidServerHost = (hostname: string): boolean => {
  if (hostname.startsWith("[") && hostname.endsWith("]")) {
    return /^[0-9a-f:.]+$/i.test(hostname.slice(1, -1))
  }
  const name = hostname.endsWith(".") ? hostname.slice(0, -1) : hostname
  return name !== "" && HOST_LABEL.test(name)
}

const isLocalHttpHost = (hostname: string): boolean =>
  LOCAL_HTTP_HOSTS.has(hostname) || hostname.endsWith(".local")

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

  if (
    !isValidServerHost(url.hostname) ||
    url.username !== "" ||
    url.password !== ""
  ) {
    throw new ServerUrlError("invalid", "That address does not look right.")
  }

  return {
    insecure: url.protocol === "http:",
    origin: url.origin,
  }
}

// A release build only talks to plain http servers on this device, so a
// self-hosted server on the internet needs https. Development builds keep
// accepting any address.
export const parseServerAddress = (
  input: string,
  options: { allowRemoteHttp: boolean }
): NormalizedServerUrl => {
  const normalized = normalizeServerUrl(input)
  if (!normalized.insecure || options.allowRemoteHttp) {
    return normalized
  }

  if (isLocalHttpHost(new URL(normalized.origin).hostname)) {
    return normalized
  }

  throw new ServerUrlError("insecure_http", USE_HTTPS_MESSAGE)
}

export const serverHost = (origin: string): string => {
  try {
    return new URL(origin).host
  } catch {
    return origin
  }
}
