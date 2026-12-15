import { describe, expect, it } from "vitest"

import {
  DISCARD_PROFILE_CONFIRM,
  DISCARD_PROFILE_DESCRIPTION,
  DISCARD_PROFILE_KEEP_EDITING,
  DISCARD_PROFILE_TITLE,
} from "./profile-discard"

describe("profile discard copy", () => {
  it("asks before discarding profile changes", () => {
    expect(DISCARD_PROFILE_TITLE).toBe("Discard changes?")
    expect(DISCARD_PROFILE_DESCRIPTION).toBe(
      "Your unsaved changes will not be saved."
    )
    expect(DISCARD_PROFILE_KEEP_EDITING).toBe("Keep editing")
    expect(DISCARD_PROFILE_CONFIRM).toBe("Discard")
  })
})
