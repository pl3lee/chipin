const MAX_FRAMES = 20
const MAX_POSITION_LENGTH = 7

// The only error names that may cross: the standard JS and DOM error classes.
// Anything else, however token-like, collapses to the fallback.
const KNOWN_ERROR_NAMES: ReadonlySet<string> = new Set([
  "AbortError",
  "AggregateError",
  "DOMException",
  "Error",
  "EvalError",
  "InternalError",
  "RangeError",
  "ReferenceError",
  "SyntaxError",
  "TypeError",
  "URIError",
])

const ERROR_CLASS_FALLBACK = "UnknownError"

const FILE_PATTERN = /^[A-Za-z0-9_-]{1,64}\.(?:bundle|cjs|js|jsx|mjs|ts|tsx)$/u
const FUNCTION_PATTERN = /^[A-Za-z_$][A-Za-z0-9_$]{0,63}$/u
const HEX_TOKEN_PATTERN = /^[A-Fa-f0-9]{16,}$/u
const POSITION_PATTERN = new RegExp(`^\\d{1,${MAX_POSITION_LENGTH}}$`, "u")

const basename = (path: string): string | null => {
  const clean = path.split(/[?#]/u)[0] ?? ""
  const parts = clean.split(/[\\/]/u).filter((part) => part !== "")
  const last = parts[parts.length - 1]
  if (last === undefined || !FILE_PATTERN.test(last)) {
    return null
  }
  const stem = last.slice(0, last.lastIndexOf("."))
  if (
    !/^[A-Za-z][A-Za-z0-9_-]{0,63}$/u.test(stem) ||
    HEX_TOKEN_PATTERN.test(stem)
  ) {
    return null
  }
  return last
}

const isKnownFunction = (fn: string): boolean =>
  FUNCTION_PATTERN.test(fn) && !HEX_TOKEN_PATTERN.test(fn)

const isPosition = (value: string | undefined): value is string =>
  value !== undefined && POSITION_PATTERN.test(value)

// stableErrorClass names an error only when its class is one of the known JS
// error names. Messages and custom names never cross.
export const stableErrorClass = (error: unknown): string => {
  if (typeof error !== "object" || error === null) {
    return ERROR_CLASS_FALLBACK
  }
  const name = (error as { name?: unknown }).name
  if (typeof name !== "string" || !KNOWN_ERROR_NAMES.has(name)) {
    return ERROR_CLASS_FALLBACK
  }
  return name
}

// sanitizeStackFrames keeps each frame's function name, known script basename
// and position. Directory paths, queries, unknown files and token-like names
// are dropped, so a frame can never carry a name, an address or a token.
export const sanitizeStackFrames = (stack: unknown): string[] => {
  if (typeof stack !== "string") {
    return []
  }
  const frames: string[] = []
  const push = (
    fn: string | undefined,
    path: string | undefined,
    line: string | undefined,
    column: string | undefined
  ): void => {
    if (fn === undefined || path === undefined) {
      return
    }
    const file = basename(path)
    if (
      file !== null &&
      isKnownFunction(fn) &&
      isPosition(line) &&
      isPosition(column)
    ) {
      frames.push(`${fn}@${file}:${line}:${column}`)
    }
  }
  for (const line of stack.split("\n")) {
    if (frames.length >= MAX_FRAMES) {
      break
    }
    const trimmed = line.trim()
    if (trimmed === "") {
      continue
    }
    const hermes = /^(.+?)@(.+?):(\d+):(\d+)$/u.exec(trimmed)
    if (hermes) {
      push(hermes[1], hermes[2], hermes[3], hermes[4])
      continue
    }
    const v8 = /^at\s+(.+?)\s*\((.+?):(\d+):(\d+)\)$/u.exec(trimmed)
    if (v8) {
      push(v8[1], v8[2], v8[3], v8[4])
    }
  }
  return frames
}

// sanitizeError rebuilds an error from the stable class and sanitized frames
// alone. The original message and any custom fields never cross over.
export const sanitizeError = (error: unknown): Error => {
  const name = stableErrorClass(error)
  const clean = new Error(name)
  Object.defineProperty(clean, "name", { enumerable: false, value: name })
  const frames =
    typeof error === "object" && error !== null
      ? sanitizeStackFrames((error as { stack?: unknown }).stack)
      : []
  clean.stack = frames.join("\n")
  return clean
}
