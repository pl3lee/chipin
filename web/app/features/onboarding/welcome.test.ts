import { describe, expect, it } from "vitest"

import {
  addFriendDestination,
  addFriendRequested,
  appReturnTo,
  profileErrorMessage,
  setupSkippedStorageKey,
  shouldShowFinishSetupCard,
  welcomeDestination,
  welcomeIntent,
  welcomeNameError,
  welcomeStep,
} from "./welcome"

describe("appReturnTo", () => {
  it("keeps a deep link inside the app, with its query string", () => {
    expect(
      appReturnTo("/app/groups/0195df03-b401-7000-8000-000000006001")
    ).toBe("/app/groups/0195df03-b401-7000-8000-000000006001")
    expect(appReturnTo("/app/friends/0195df03?tab=activity")).toBe(
      "/app/friends/0195df03?tab=activity"
    )
    expect(appReturnTo("/app")).toBe("/app")
  })

  it("replaces a target outside the app with the app home", () => {
    expect(appReturnTo("/join/abc123")).toBe("/app")
    expect(appReturnTo("/device?user_code=BCDF-GHJK")).toBe("/app")
    expect(appReturnTo("/")).toBe("/app")
    expect(appReturnTo("/application")).toBe("/app")
    expect(appReturnTo("/app/../join/abc")).toBe("/app")
    expect(appReturnTo("/app/./settings")).toBe("/app/settings")
  })

  it("refuses values that would leave the site", () => {
    expect(appReturnTo("//evil.example")).toBe("/app")
    expect(appReturnTo("/\\evil.example")).toBe("/app")
    expect(appReturnTo("https://evil.example/app")).toBe("/app")
    expect(appReturnTo("javascript:alert(1)")).toBe("/app")
    expect(appReturnTo("/app\nSet-Cookie: x=1")).toBe("/app")
  })

  it("falls back for empty and non-string values", () => {
    expect(appReturnTo(undefined)).toBe("/app")
    expect(appReturnTo("")).toBe("/app")
    expect(appReturnTo(7)).toBe("/app")
  })
})

describe("welcomeStep", () => {
  it("opens on the about step and reaches the start step by name", () => {
    expect(welcomeStep(null)).toBe("about")
    expect(welcomeStep("about")).toBe("about")
    expect(welcomeStep("start")).toBe("start")
    expect(welcomeStep("anything-else")).toBe("about")
  })
})

describe("profileErrorMessage", () => {
  it("explains the error keys the profile update sends", () => {
    expect(profileErrorMessage("invalid_currency")).toBe(
      "Choose a currency from the list."
    )
    expect(profileErrorMessage("invalid_name")).toBe(
      "Enter a name between 1 and 80 characters."
    )
  })

  it("falls back for an unknown or missing key", () => {
    expect(profileErrorMessage("something_else")).toBe(
      "Your details were not saved. Try again."
    )
    expect(profileErrorMessage(undefined)).toBe(
      "Your details were not saved. Try again."
    )
  })
})

describe("welcomeIntent", () => {
  it("reads only the buttons the page draws", () => {
    for (const intent of [
      "save",
      "complete",
      "friend",
      "group",
      "skipAbout",
      "standaloneSkip",
    ]) {
      expect(welcomeIntent(intent)).toBe(intent)
    }
  })

  it("refuses object properties and anything else a form can send", () => {
    expect(welcomeIntent("toString")).toBeNull()
    expect(welcomeIntent("constructor")).toBeNull()
    expect(welcomeIntent("__proto__")).toBeNull()
    expect(welcomeIntent("hasOwnProperty")).toBeNull()
    expect(welcomeIntent("")).toBeNull()
    expect(welcomeIntent(null)).toBeNull()
    expect(welcomeIntent(7)).toBeNull()
  })
})

describe("welcomeDestination", () => {
  it("opens the group editor and the Add a friend form", () => {
    expect(welcomeDestination("group", "/app")).toBe("/app/groups/new")
    expect(welcomeDestination("friend", "/app")).toBe(
      "/app/friends?addFriend=1"
    )
  })

  it("goes back where the person asked for when the flow is over", () => {
    expect(welcomeDestination("complete", "/app/groups/1?tab=x")).toBe(
      "/app/groups/1?tab=x"
    )
    expect(welcomeDestination("save", "/app")).toBe("/app")
  })
})

describe("addFriendRequested", () => {
  it("reads the one link both sides use", () => {
    expect(addFriendDestination()).toBe("/app/friends?addFriend=1")
    expect(addFriendRequested("1")).toBe(true)
    expect(addFriendRequested("0")).toBe(false)
    expect(addFriendRequested(null)).toBe(false)
  })
})

describe("shouldShowFinishSetupCard", () => {
  it("shows only for the person whose record this device kept", () => {
    expect(setupSkippedStorageKey("user-1")).toBe("chipin.setupSkipped.user-1")
    expect(shouldShowFinishSetupCard({ stored: "1", userId: "user-1" })).toBe(
      true
    )
    expect(shouldShowFinishSetupCard({ stored: null, userId: "user-1" })).toBe(
      false
    )
    expect(shouldShowFinishSetupCard({ stored: "1", userId: "" })).toBe(false)
  })
})

describe("welcomeNameError", () => {
  it("refuses a blank name and a name that is too long", () => {
    expect(welcomeNameError("   ")).toBe("Enter your name.")
    expect(welcomeNameError("a".repeat(81))).toBe(
      "Keep your name under 80 characters."
    )
  })

  it("accepts an ordinary name", () => {
    expect(welcomeNameError(" Ada Lovelace ")).toBeNull()
  })
})
