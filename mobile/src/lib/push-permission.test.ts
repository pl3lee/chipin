import { describe, expect, it } from "vitest"

import {
  type PushPermission,
  type PushPermissionState,
  permissionState,
} from "./push-permission"

describe("permissionState", () => {
  const cases: readonly {
    expected: PushPermissionState
    label: string
    permission: PushPermission
  }[] = [
    {
      expected: "undetermined",
      label: "asks on iOS before the alert was shown",
      permission: { canAskAgain: true, granted: false, status: "undetermined" },
    },
    {
      expected: "denied",
      label: "gives up on iOS once the alert was refused",
      permission: { canAskAgain: false, granted: false, status: "denied" },
    },
    {
      expected: "undetermined",
      label: "asks on Android 13, which calls a fresh install denied",
      permission: { canAskAgain: true, granted: false, status: "denied" },
    },
    {
      expected: "granted",
      label: "allows what the phone granted",
      permission: { canAskAgain: true, granted: true, status: "granted" },
    },
  ]

  it.each(cases)("$label", ({ expected, permission }) => {
    expect(permissionState(permission)).toBe(expected)
  })
})
