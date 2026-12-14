const STABLE_CLASS = /^[A-Za-z][A-Za-z0-9_-]{0,63}$/u
const STABLE_ERROR_CLASSES: ReadonlySet<string> = new Set([
  "AggregateError",
  "ApiError",
  "Error",
  "EvalError",
  "RangeError",
  "ReferenceError",
  "SyntaxError",
  "TypeError",
  "URIError",
])
const SAFE_BUNDLE_FILE =
  /^[A-Za-z0-9][A-Za-z0-9._-]*\.(?:js|mjs|cjs|jsx|ts|tsx)$/u
const SENSITIVE_KEY =
  /(?:token|secret|password|passwd|authorization|cookie|api[_-]?key|credential)/iu
const URL_KEY =
  /(?:^|[_$])(?:url|uri|href|referrer|referer|search|query)(?:$|[_$])/iu
const MAX_DEPTH = 6
const MAX_FRAMES = 10
export const REDACTED_URL = "https://chipin.invalid/redacted"

export const stableErrorClass = (error: unknown): string => {
  if (error instanceof Error && STABLE_ERROR_CLASSES.has(error.name)) {
    return error.name
  }
  return "Error"
}

const frameLocation = (raw: string): string => {
  const trimmed = raw.trim()
  const position = /:(\d+):(\d+)$/u.exec(trimmed)
  const location = position ? trimmed.slice(0, position.index) : trimmed
  const withoutQuery = location.split(/[?#]/u)[0] ?? ""
  const segments = withoutQuery.split(/[\\/]/u).filter((part) => part !== "")
  const last = segments.at(-1) ?? "anonymous"
  const base = SAFE_BUNDLE_FILE.test(last) ? last : "anonymous"
  return position ? `${base}:${position[1]}:${position[2]}` : base
}

export const sanitizeStack = (stack: string | undefined): string => {
  if (!stack) {
    return ""
  }
  const frames: string[] = []
  for (const line of stack.split("\n")) {
    const match = /^\s*at\s+(?:(.+?)\s+\()?(.+?)\)?$/u.exec(line)
    if (!match) {
      continue
    }
    const fn = (match[1] ?? "anonymous").trim()
    const safeFn = STABLE_CLASS.test(fn.replace(/\s+/gu, "_"))
      ? fn
      : "anonymous"
    frames.push(`at ${safeFn} (${frameLocation(match[2] ?? "")})`)
    if (frames.length >= MAX_FRAMES) {
      break
    }
  }
  return frames.join("\n")
}

export const sanitizedError = (error: unknown): Error => {
  const errorClass = stableErrorClass(error)
  const clean = new Error(errorClass)
  clean.name = errorClass
  const stack = error instanceof Error ? sanitizeStack(error.stack) : ""
  clean.stack = stack ? `${errorClass}\n${stack}` : errorClass
  return clean
}

const scrubString = (value: string): string => {
  if (/^[a-z][a-z0-9+.-]*:\/\//iu.test(value)) {
    return frameLocation(value)
  }
  return value
}

export const scrubProperties = (value: unknown, depth = 0): unknown => {
  if (depth > MAX_DEPTH) {
    return undefined
  }
  if (typeof value === "string") {
    return scrubString(value)
  }
  if (Array.isArray(value)) {
    return value.map((entry) => scrubProperties(entry, depth + 1))
  }
  if (typeof value === "object" && value !== null) {
    const out: Record<string, unknown> = {}
    for (const [key, entry] of Object.entries(value)) {
      if (key === "$snapshot_data") {
        if (typeof entry === "string" || Array.isArray(entry)) {
          out[key] = entry
        }
        continue
      }
      if (/pathname/iu.test(key) || key === "$host") {
        continue
      }
      if (SENSITIVE_KEY.test(key)) {
        continue
      }
      if (key === "abs_path" || key === "$current_url") {
        continue
      }
      if (URL_KEY.test(key)) {
        continue
      }
      if (key === "$exception_message" && typeof entry === "string") {
        const secret = /token|secret|https?:\/\//iu.test(entry)
        out[key] = secret ? "Error" : scrubString(entry)
        continue
      }
      if (key === "filename" && typeof entry === "string") {
        out[key] = frameLocation(entry)
        continue
      }
      const scrubbed = scrubProperties(entry, depth + 1)
      if (scrubbed !== undefined) {
        out[key] = scrubbed
      }
    }
    return out
  }
  return value
}

// Shallow, targeted redaction of recorder metadata events inside an
// otherwise untouched snapshot array. Node content is already masked by
// recorder options; only URL and title metadata are rewritten here.
export const redactSnapshotMetadata = (data: unknown): void => {
  if (!Array.isArray(data)) {
    return
  }
  for (const entry of data) {
    if (typeof entry !== "object" || entry === null) {
      continue
    }
    const record = entry as Record<string, unknown>
    const payload = record.data
    if (typeof payload !== "object" || payload === null) {
      continue
    }
    const payloadRecord = payload as Record<string, unknown>
    if (record.type === 4 || record.type === 5) {
      if ("href" in payloadRecord) {
        payloadRecord.href = REDACTED_URL
      }
      if ("title" in payloadRecord) {
        payloadRecord.title = "redacted"
      }
      const nested = payloadRecord.payload
      if (typeof nested === "object" && nested !== null) {
        const nestedRecord = nested as Record<string, unknown>
        for (const key of ["href", "url", "location"]) {
          if (key in nestedRecord) {
            nestedRecord[key] = REDACTED_URL
          }
        }
        for (const key of ["title", "path", "pathname"]) {
          if (key in nestedRecord) {
            nestedRecord[key] = "redacted"
          }
        }
      } else if (typeof nested === "string" && /https?:\/\//iu.test(nested)) {
        payloadRecord.payload = "redacted"
      }
    }
  }
}
