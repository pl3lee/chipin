import { afterEach, describe, expect, it, vi } from "vitest"
import * as links from "./group-links"

const url = "https://chipin.example/join/example-token"

afterEach(() => vi.unstubAllGlobals())

describe("shareGroupInvite", () => {
  it("shares the group name and original invite URL", async () => {
    const share = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal("navigator", { share })

    await expect(links.shareGroupInvite("Lisbon trip", url)).resolves.toBe(
      "shared"
    )
    expect(share).toHaveBeenCalledWith({
      title: "Join Lisbon trip on ChipIn",
      url,
    })
  })

  it("copies the original URL when sharing is unavailable", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal("navigator", { clipboard: { writeText } })

    await expect(links.shareGroupInvite("Lisbon trip", url)).resolves.toBe(
      "copied"
    )
    expect(writeText).toHaveBeenCalledWith(url)
  })

  it("preserves the invite after dismissing the share chooser", async () => {
    const writeText = vi.fn()
    const share = vi.fn().mockRejectedValue(new DOMException("", "AbortError"))
    vi.stubGlobal("navigator", { clipboard: { writeText }, share })

    await expect(links.shareGroupInvite("Lisbon trip", url)).resolves.toBe(
      "cancelled"
    )
    expect(writeText).not.toHaveBeenCalled()
  })
})
