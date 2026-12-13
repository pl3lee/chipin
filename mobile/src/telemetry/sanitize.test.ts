import { describe, expect, it } from "vitest"

import {
  sanitizeError,
  sanitizeStackFrames,
  stableErrorClass,
} from "./sanitize"

const SECRET = "https://user:token@chipin.example.com/expenses/42?note=Alice"

describe("stableErrorClass", () => {
  it("keeps a plain class name and drops the message", () => {
    const error = new TypeError(SECRET)
    expect(stableErrorClass(error)).toBe("TypeError")
  })

  it("rejects names that carry free text or path separators", () => {
    const error = new Error("boom")
    error.name = "weird name/with slash"
    expect(stableErrorClass(error)).toBe("UnknownError")
  })

  it("maps non-errors to a stable class", () => {
    expect(stableErrorClass(SECRET)).toBe("UnknownError")
    expect(stableErrorClass(null)).toBe("UnknownError")
    expect(stableErrorClass({ message: SECRET })).toBe("UnknownError")
  })
})

describe("sanitizeStackFrames", () => {
  it("keeps only function, basename and position from Hermes frames", () => {
    const stack = [
      "TypeError: " + SECRET,
      "render@file:///Users/alice/phone/src/screens/Home.tsx?token=secret:12:34",
      "anonymous@/src/lib/api.ts:5:6",
      "not a frame at all " + SECRET,
    ].join("\n")

    expect(sanitizeStackFrames(stack)).toEqual([
      "render@Home.tsx:12:34",
      "anonymous@api.ts:5:6",
    ])
  })

  it("keeps only the basename from V8 style frames", () => {
    const stack = "Error: x\\n    at doThing dir\\nsrc\\nfile.ts:10:20"

    const frames = sanitizeStackFrames(
      "Error: x\n    at doThing (/users/bob/app/src/file.ts:10:20)"
    )
    expect(frames).toEqual(["doThing@file.ts:10:20"])
    expect(stack).toContain("file.ts")
  })

  it("bounds the number of frames", () => {
    const stack = Array.from(
      { length: 40 },
      (_, i) => `f${i}@file.ts:${i}:1`
    ).join("\n")
    expect(sanitizeStackFrames(stack)).toHaveLength(20)
  })

  it("returns nothing for a non-string stack", () => {
    expect(sanitizeStackFrames(undefined)).toEqual([])
    expect(sanitizeStackFrames(42)).toEqual([])
  })
})

describe("sanitizeError", () => {
  it("builds an error carrying only the stable class and sanitized frames", () => {
    const error = new RangeError(SECRET)
    error.stack =
      "RangeError: " +
      SECRET +
      "\nwork@file:///home/billy/app/src/work.ts?token=x:3:9"

    const clean = sanitizeError(error)

    expect(clean.name).toBe("RangeError")
    expect(clean.message).toBe("RangeError")
    expect(clean.stack).toBe("work@work.ts:3:9")
    expect(clean.stack).not.toContain("billy")
    expect(clean.stack).not.toContain("token")
    expect(clean.message).not.toContain(SECRET)
  })

  it("never copies custom fields onto the sanitized error", () => {
    const error = new Error(SECRET) as Error & { url?: string }
    error.url = SECRET
    const clean = sanitizeError(error) as Error & { url?: string }
    expect(clean.url).toBeUndefined()
    expect(Object.keys(clean)).toEqual([])
  })
})

describe("allowlist tightening", () => {
  it("accepts only known JS error names", () => {
    for (const name of [
      "Error",
      "TypeError",
      "RangeError",
      "ReferenceError",
      "SyntaxError",
      "URIError",
      "EvalError",
      "AggregateError",
      "AbortError",
    ]) {
      const error = new Error("x")
      error.name = name
      expect(stableErrorClass(error), name).toBe(name)
    }
    for (const name of [
      "CustomError",
      "ApiError",
      "aliceWonderland42",
      "deadbeefcafebabe12345678",
      "TypeError<script>",
    ]) {
      const error = new Error("x")
      error.name = name
      expect(stableErrorClass(error), name).toBe("UnknownError")
    }
  })

  it("drops frames whose file is not a known bundle or script name", () => {
    const stack = [
      "work@file:///app/src/work.ts:3:9",
      "token@file:///app/src/0123456789abcdef0123456789abcdef.ts:1:1",
      "data@file:///app/src/settings.json:1:1",
      "note@file:///app/src/notes.txt:1:1",
      "bundle@file:///app/index.bundle:10:20",
    ].join("\n")
    expect(sanitizeStackFrames(stack)).toEqual([
      "work@work.ts:3:9",
      "bundle@index.bundle:10:20",
    ])
  })

  it("drops frames with token-like function names or absurd positions", () => {
    const stack = [
      "deadbeefcafebabe12345678@file:///app/src/work.ts:3:9",
      "work@file:///app/src/work.ts:123456789:9",
      "work@file:///app/src/work.ts:3:123456789",
      "work@file:///app/src/work.ts:3:9",
    ].join("\n")
    expect(sanitizeStackFrames(stack)).toEqual(["work@work.ts:3:9"])
  })
})
