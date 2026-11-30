export const MIN_SERVER_API_VERSION = 1

export type SignupMode = "open" | "invited"

export type ServerCheckFailureStatus =
  | "unavailable"
  | "unreachable"
  | "not-chipin"
  | "too-old"

export type ServerCheckSuccess = {
  apiVersion: number
  authProviders: string[]
  signupMode: SignupMode
  status: "ok"
}

export type ServerCheckFailure = { status: ServerCheckFailureStatus }

export type ServerCheckResult = ServerCheckFailure | ServerCheckSuccess

export type ServerCheckFetch = (
  url: string,
  init: RequestInit
) => Promise<Response>

export type ServerCheckOptions = {
  fetchImpl?: ServerCheckFetch
  official?: boolean
  timeoutMs?: number
}

const REQUEST_TIMEOUT_MS = 12_000

export const serverCheckMessage = (result: ServerCheckFailure): string => {
  switch (result.status) {
    case "unavailable":
      return "ChipIn is unavailable right now. Try again."
    case "unreachable":
      return "Could not reach this server. Check the address and try again."
    case "not-chipin":
      return "This address is not a ChipIn server."
    case "too-old":
      return "This server runs an older ChipIn version. Ask its owner to update it."
  }
}

// A failed check carries the sentence to show and, for the official server only,
// whether trying again can help.
export class ServerCheckError extends Error {
  readonly result: ServerCheckFailure
  readonly retryable: boolean

  constructor(result: ServerCheckFailure) {
    super(serverCheckMessage(result))
    this.name = "ServerCheckError"
    this.result = result
    this.retryable = result.status === "unavailable"
  }
}

const readAuthProviders = (value: unknown): string[] => {
  if (!Array.isArray(value)) {
    return []
  }

  const providers: string[] = []
  for (const entry of value) {
    if (typeof entry === "string" && entry !== "") {
      providers.push(entry)
    }
  }

  return providers
}

const parseServerInfo = (data: unknown): ServerCheckSuccess | null => {
  if (typeof data !== "object" || data === null) {
    return null
  }

  const record = data as Record<string, unknown>
  const apiVersion = record.api_version
  if (record.service !== "chipin") {
    return null
  }
  if (typeof apiVersion !== "number" || !Number.isInteger(apiVersion)) {
    return null
  }

  return {
    apiVersion,
    authProviders: readAuthProviders(record.auth_providers),
    signupMode: record.signup_mode === "invited" ? "invited" : "open",
    status: "ok",
  }
}

// A server that cannot answer is not a wrong address: the official one is
// unavailable and any other one is unreachable, so a 5xx from the proxy in
// front of a server during a deploy gets the same sentence as a network error.
const unreachable = (official: boolean): ServerCheckFailure => ({
  status: official ? "unavailable" : "unreachable",
})

// checkServer asks the address whether it is a ChipIn server and how old its
// contract is. A captive portal or a proxy also answers 200, so only the body
// counts. The origin must already be normalized.
export const checkServer = async (
  origin: string,
  options: ServerCheckOptions = {}
): Promise<ServerCheckResult> => {
  const fetchImpl = options.fetchImpl ?? fetch
  const timeoutMs = options.timeoutMs ?? REQUEST_TIMEOUT_MS
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)

  try {
    const response = await fetchImpl(`${origin}/v1/server`, {
      // The web app in front of a ChipIn server hands out a session cookie to
      // any anonymous request it proxies. The check must not become that
      // session: the local sign-in below reads its token from the response of
      // an anonymous /v1/me, and a cookie there makes the server answer from
      // the session instead of issuing one.
      credentials: "omit",
      headers: { Accept: "application/json" },
      signal: controller.signal,
    })
    if (response.status >= 500 && response.status <= 599) {
      return unreachable(options.official === true)
    }
    if (response.status !== 200) {
      return { status: "not-chipin" }
    }

    let data: unknown
    try {
      data = await response.json()
    } catch (error) {
      // The timeout aborts the body read like it aborts the request, and a
      // dropped connection fails it with a network error. Only a body that
      // arrived and is not JSON reports a wrong address.
      if (controller.signal.aborted || !(error instanceof SyntaxError)) {
        return unreachable(options.official === true)
      }

      return { status: "not-chipin" }
    }

    const info = parseServerInfo(data)
    if (info === null) {
      return { status: "not-chipin" }
    }

    if (info.apiVersion < MIN_SERVER_API_VERSION) {
      return { status: "too-old" }
    }

    return info
  } catch {
    return unreachable(options.official === true)
  } finally {
    clearTimeout(timer)
  }
}
