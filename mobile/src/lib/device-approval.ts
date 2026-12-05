import { ApiError } from "@/api/api-error"
import { describeError } from "@/lib/errors"

// The server issues eight characters in two groups, drawn from the alphabet
// without the letters that read as another one.
export const USER_CODE_GROUPS = 2
export const USER_CODE_GROUP_LENGTH = 4
const USER_CODE_LENGTH = USER_CODE_GROUPS * USER_CODE_GROUP_LENGTH
const COMPLETE_CODE = /^[A-Z0-9]{4}-[A-Z0-9]{4}$/

const DEVICE_PATH = "/device"

// A code field that inserts the dash itself, so a person types eight characters
// and reads the shape the agent showed them.
export const formatUserCode = (value: string): string => {
  const characters = value
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, USER_CODE_LENGTH)

  if (characters.length <= USER_CODE_GROUP_LENGTH) {
    return characters
  }

  return `${characters.slice(0, USER_CODE_GROUP_LENGTH)}-${characters.slice(
    USER_CODE_GROUP_LENGTH
  )}`
}

export const isUserCodeComplete = (code: string): boolean =>
  COMPLETE_CODE.test(code)

const decode = (value: string): string => {
  try {
    return decodeURIComponent(value.replace(/\+/g, " "))
  } catch {
    return value
  }
}

const queryParameter = (query: string, name: string): string | null => {
  for (const pair of query.split("&")) {
    const separator = pair.indexOf("=")
    const key = decode(separator === -1 ? pair : pair.slice(0, separator))
    if (key !== name) {
      continue
    }
    return decode(separator === -1 ? "" : pair.slice(separator + 1))
  }

  return null
}

const linkParts = (value: string): { path: string; query: string } => {
  const trimmed = value.trim()
  const withoutHash = trimmed.split("#")[0] ?? ""
  const questionMark = withoutHash.indexOf("?")
  const target =
    questionMark === -1 ? withoutHash : withoutHash.slice(0, questionMark)
  const query = questionMark === -1 ? "" : withoutHash.slice(questionMark + 1)
  const scheme = /^[a-z][a-z0-9+.-]*:\/\//i.exec(target)
  const hostAndPath = scheme === null ? target : target.slice(scheme[0].length)
  const slash = hostAndPath.indexOf("/")

  return {
    path: (slash === -1 ? "" : hostAndPath.slice(slash)).replace(/\/+$/, ""),
    query,
  }
}

// A QR code an agent shows is any host's /device page with the code on it; the
// app trusts the code, not the address it came from.
export const userCodeFromLink = (value: string): string | null => {
  const { path, query } = linkParts(value)
  if (path !== DEVICE_PATH) {
    return null
  }

  const code = formatUserCode(queryParameter(query, "user_code") ?? "")
  return isUserCodeComplete(code) ? code : null
}

export const WRONG_CODE_MESSAGE =
  "That code is wrong or expired. Check the code your agent shows."
export const DENIED_MESSAGE = "Access denied."

export const deviceRequestErrorMessage = (error: unknown): string =>
  error instanceof ApiError && error.status === 404
    ? WRONG_CODE_MESSAGE
    : describeError(error)

export const connectedMessage = (clientName: string): string =>
  `${clientName} is connected. You can go back to it.`
