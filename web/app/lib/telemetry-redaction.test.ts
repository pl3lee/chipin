import { describe, expect, it } from "vitest"
import {
  sanitizedError,
  scrubProperties,
  stableErrorClass,
} from "./telemetry-redaction"

const SECRET_URL =
  "https://app.example/join/0d1f2e3c4b5a69788796a5b4c3d2e1f0?claim_attempt_token=sekret&token=abc"

describe("stableErrorClass", () => {
  it("keeps a plain class name and drops everything else", () => {
    const error = new TypeError(`failed at ${SECRET_URL}`)
    expect(stableErrorClass(error)).toBe("TypeError")
    expect(stableErrorClass(new Error("boom"))).toBe("Error")
    expect(stableErrorClass("boom")).toBe("Error")
    expect(stableErrorClass(null)).toBe("Error")
    const weird = new Error("x")
    weird.name = `bad ${SECRET_URL}`
    expect(stableErrorClass(weird)).toBe("Error")
    const custom = new Error("x")
    custom.name = "MyCustomProblem"
    expect(stableErrorClass(custom)).toBe("Error")
  })
})

describe("sanitizedError", () => {
  it("carries only the stable class and scrubbed frames", () => {
    const error = new Error(`boom ${SECRET_URL}`)
    error.stack = `Error: boom ${SECRET_URL}\n    at doThing (${SECRET_URL}:10:5)\n    at other (https://cdn.example/app.js?v=sekret:2:3)`
    const clean = sanitizedError(error)
    expect(clean.name).toBe("Error")
    expect(clean.message).toBe("Error")
    expect(clean.stack).toContain("doThing")
    expect(JSON.stringify({ m: clean.message, s: clean.stack })).not.toContain(
      "sekret"
    )
    expect(JSON.stringify({ m: clean.message, s: clean.stack })).not.toContain(
      "0d1f2e3c"
    )
    expect(clean.stack).not.toContain("https://")
  })
})

describe("scrubProperties", () => {
  it("scrubs nested SDK fields, urls and tokens", () => {
    const input = {
      $current_url: SECRET_URL,
      $exception_message: `boom ${SECRET_URL}`,
      $exception_stacktrace: {
        frames: [
          {
            abs_path: SECRET_URL,
            filename: SECRET_URL,
            function: "doThing",
            lineno: 10,
          },
        ],
      },
      $exception_type: "TypeError",
      $initial_pathname: "/join/secret",
      $pathname: "/join/0d1f2e3c",
      $snapshot_data: "compressed-opaque-payload",
      nested: {
        access_token: "sekret",
        keep: "ok",
        deep: { href: SECRET_URL },
      },
    }
    const out = scrubProperties(input) as Record<string, unknown>
    const text = JSON.stringify(out)
    expect(text).not.toContain("sekret")
    expect(text).not.toContain("0d1f2e3c")
    expect(text).not.toContain("https://")
    expect(out.$exception_type).toBe("TypeError")
    expect(text).toContain("doThing")
    expect(text).toContain("compressed-opaque-payload")
    expect(text).not.toContain("$pathname")
    const withObjectSnapshot = scrubProperties({
      $snapshot_data: { href: SECRET_URL },
    }) as Record<string, unknown>
    expect(withObjectSnapshot.$snapshot_data).toBeUndefined()
  })
})
