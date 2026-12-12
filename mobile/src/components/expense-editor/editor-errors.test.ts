import { describe, expect, it } from "vitest"

import { errorField } from "./editor-errors"

describe("errorField", () => {
  it("maps a network failure to the server-unreachable text", () => {
    expect(errorField(new Error("Network request failed"))).toEqual({
      field: "general",
      message: "Can't reach your server. Check that it is running.",
    })
  })
})
