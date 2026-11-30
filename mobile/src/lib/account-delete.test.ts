import { describe, expect, it } from "vitest"

import {
  canSubmitDeleteAccount,
  DELETE_ACCOUNT_CONFIRM_WORD,
  deleteAccountReducer,
  initialDeleteAccountState,
} from "./account-delete"

describe("canSubmitDeleteAccount", () => {
  it("needs the exact word", () => {
    expect(canSubmitDeleteAccount(initialDeleteAccountState)).toBe(false)
    expect(
      canSubmitDeleteAccount({
        ...initialDeleteAccountState,
        confirmation: DELETE_ACCOUNT_CONFIRM_WORD.toLowerCase(),
      })
    ).toBe(false)
    expect(
      canSubmitDeleteAccount({
        ...initialDeleteAccountState,
        confirmation: ` ${DELETE_ACCOUNT_CONFIRM_WORD}`,
      })
    ).toBe(false)
    expect(
      canSubmitDeleteAccount({
        ...initialDeleteAccountState,
        confirmation: DELETE_ACCOUNT_CONFIRM_WORD,
      })
    ).toBe(true)
  })
})

describe("deleteAccountReducer", () => {
  it("submits once and reports a failure", () => {
    const confirmed = deleteAccountReducer(initialDeleteAccountState, {
      confirmation: DELETE_ACCOUNT_CONFIRM_WORD,
      type: "confirmationChanged",
    })
    const deleting = deleteAccountReducer(confirmed, { type: "submit" })

    expect(deleting.phase).toBe("deleting")
    expect(canSubmitDeleteAccount(deleting)).toBe(false)

    const failed = deleteAccountReducer(deleting, {
      message: "Can't reach your server. Check that it is running.",
      type: "failed",
    })

    expect(failed).toEqual({
      confirmation: DELETE_ACCOUNT_CONFIRM_WORD,
      error: "Can't reach your server. Check that it is running.",
      phase: "failed",
    })
    expect(canSubmitDeleteAccount(failed)).toBe(true)
  })

  it("leaves nothing to submit while deleting", () => {
    const confirmed = {
      ...initialDeleteAccountState,
      confirmation: DELETE_ACCOUNT_CONFIRM_WORD,
      phase: "deleting" as const,
    }
    expect(canSubmitDeleteAccount(confirmed)).toBe(false)
  })

  it("clears the last failure when the word is edited", () => {
    const failed = deleteAccountReducer(
      { ...initialDeleteAccountState, phase: "confirming" },
      { message: "Something went wrong.", type: "failed" }
    )
    const retried = deleteAccountReducer(failed, {
      confirmation: "DELETE",
      type: "confirmationChanged",
    })

    expect(retried.error).toBeNull()
    expect(canSubmitDeleteAccount(retried)).toBe(true)
  })

  it("ends deleted and stays deleted", () => {
    const deleting = deleteAccountReducer(initialDeleteAccountState, {
      type: "submit",
    })
    const deleted = deleteAccountReducer(deleting, { type: "deleted" })

    expect(deleted.phase).toBe("deleted")
    expect(deleted.error).toBeNull()
    expect(canSubmitDeleteAccount(deleted)).toBe(false)
  })
})
