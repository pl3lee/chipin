import { describe, expect, it } from "vitest"

import { scannerPermissionRequest } from "./device-code-permission"

describe("scanner auto permission request", () => {
  it("requests once per opening even when Android keeps canAskAgain true after denial", () => {
    const denied = { canAskAgain: true, granted: false }

    const first = scannerPermissionRequest({
      permission: denied,
      requested: false,
    })
    expect(first).toEqual({ request: true, requested: true })

    const repeated = scannerPermissionRequest({
      permission: { ...denied },
      requested: first.requested,
    })
    expect(repeated).toEqual({ request: false, requested: true })

    const nextOpening = scannerPermissionRequest({
      permission: denied,
      requested: false,
    })
    expect(nextOpening).toEqual({ request: true, requested: true })
  })

  it("waits for status and does not auto-request granted or permanently denied permission", () => {
    expect(
      scannerPermissionRequest({ permission: null, requested: false })
    ).toEqual({ request: false, requested: false })
    expect(
      scannerPermissionRequest({
        permission: { canAskAgain: true, granted: true },
        requested: false,
      })
    ).toEqual({ request: false, requested: true })
    expect(
      scannerPermissionRequest({
        permission: { canAskAgain: false, granted: false },
        requested: false,
      })
    ).toEqual({ request: false, requested: true })
  })
})
