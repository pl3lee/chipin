import { describe, expect, it } from "vitest"

import {
  connectedMessage,
  DENIED_MESSAGE,
  formatUserCode,
  isUserCodeComplete,
  userCodeFromLink,
  WRONG_CODE_MESSAGE,
} from "./device-approval"

describe("formatUserCode", () => {
  it("inserts the dash after four characters", () => {
    expect(formatUserCode("")).toBe("")
    expect(formatUserCode("bcdf")).toBe("BCDF")
    expect(formatUserCode("bcdfg")).toBe("BCDF-G")
    expect(formatUserCode("bcdfghjk")).toBe("BCDF-GHJK")
  })

  it("takes what a person pastes", () => {
    expect(formatUserCode("bcdf-ghjk")).toBe("BCDF-GHJK")
    expect(formatUserCode(" bcdf ghjk ")).toBe("BCDF-GHJK")
    expect(formatUserCode("bcdf-ghjk-x")).toBe("BCDF-GHJK")
  })
})

describe("isUserCodeComplete", () => {
  it("needs both groups filled", () => {
    expect(isUserCodeComplete("BCDF-GHJK")).toBe(true)
    expect(isUserCodeComplete("BCDF-GHJ")).toBe(false)
    expect(isUserCodeComplete("BCDFGHJK")).toBe(false)
    expect(isUserCodeComplete("bcdf-ghjk")).toBe(false)
  })
})

describe("userCodeFromLink", () => {
  it("reads the code out of a device link on any host", () => {
    expect(
      userCodeFromLink("https://getchipin.app/device?user_code=bcdf-ghjk")
    ).toBe("BCDF-GHJK")
    expect(
      userCodeFromLink("http://10.0.2.2:15173/device?user_code=BCDFGHJK")
    ).toBe("BCDF-GHJK")
    expect(
      userCodeFromLink(
        "https://chipin.example.com/device/?user_code=bcdfghjk&x=1#top"
      )
    ).toBe("BCDF-GHJK")
    expect(
      userCodeFromLink(
        "https://chipin.example.com/device?x=1&user_code=bcdfghjk"
      )
    ).toBe("BCDF-GHJK")
  })

  it("rejects a link that is not a device page", () => {
    expect(userCodeFromLink("")).toBeNull()
    expect(
      userCodeFromLink("https://getchipin.app/join?user_code=bcdf-ghjk")
    ).toBeNull()
    expect(userCodeFromLink("https://getchipin.app/device")).toBeNull()
    expect(
      userCodeFromLink("https://getchipin.app/device?user_code=abc")
    ).toBeNull()
    expect(
      userCodeFromLink("https://getchipin.app/app/device?user_code=bcdfghjk")
    ).toBeNull()
  })
})

describe("approval messages", () => {
  it("names the client in the result", () => {
    expect(connectedMessage("Claude Code")).toBe(
      "Claude Code is connected. You can go back to it."
    )
    expect(DENIED_MESSAGE).toBe("Access denied.")
    expect(WRONG_CODE_MESSAGE).toBe(
      "That code is wrong or expired. Check the code your agent shows."
    )
  })
})
