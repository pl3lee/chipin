import { describe, expect, it } from "vitest"

import {
  initialThumbnailState,
  thumbnailFailed,
  thumbnailForSource,
  thumbnailReady,
  thumbnailReadyUri,
} from "./avatar-thumbnail-state"

const FIRST = "https://chipin.example.test/v1/avatars/first"
const SECOND = "https://chipin.example.test/v1/avatars/second"

describe("avatar thumbnail state", () => {
  it("turns captured pixels into an in-memory data URI", () => {
    const rendering = thumbnailForSource(FIRST)
    const ready = thumbnailReady(rendering, FIRST, "AAAA")

    expect(ready).toEqual({
      key: FIRST,
      status: "ready",
      uri: "data:image/png;base64,AAAA",
    })
    expect(thumbnailReadyUri(ready)).toBe("data:image/png;base64,AAAA")
  })

  it("falls back when capture fails and ignores an empty render", () => {
    const rendering = thumbnailForSource(FIRST)
    expect(thumbnailReady(rendering, FIRST, "")).toBe(rendering)

    const failed = thumbnailFailed(rendering, FIRST)
    expect(failed).toEqual({ key: FIRST, status: "failed" })
    expect(thumbnailReadyUri(failed)).toBeUndefined()
    expect(thumbnailFailed(failed, FIRST)).toBe(failed)
  })

  it("returns to idle without a photo", () => {
    expect(thumbnailForSource(undefined)).toEqual(initialThumbnailState)
    expect(thumbnailForSource("")).toEqual(initialThumbnailState)
  })

  it("ignores a late render or failure from a previous photo", () => {
    const current = thumbnailForSource(SECOND)

    expect(thumbnailReady(current, FIRST, "AAAA")).toBe(current)
    expect(thumbnailFailed(current, FIRST)).toBe(current)

    const ready = thumbnailReady(current, SECOND, "BBBB")
    expect(ready.uri).toBe("data:image/png;base64,BBBB")
    expect(thumbnailReady(ready, FIRST, "AAAA")).toBe(ready)
    expect(thumbnailFailed(ready, FIRST)).toBe(ready)
  })
})
