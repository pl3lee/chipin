import { describe, expect, it } from "vitest"

import { sectionLoadError, sectionState } from "./section-error"

describe("sectionLoadError", () => {
  it("names each section that failed to load", () => {
    expect(sectionLoadError("expenses")).toEqual({
      title: "Couldn't load expenses.",
      body: null,
    })
    expect(sectionLoadError("blocked")).toEqual({
      title: "Couldn't load blocked people.",
      body: null,
    })
    expect(sectionLoadError("totals")).toEqual({
      title: "Couldn't load totals.",
      body: null,
    })
    expect(sectionLoadError("preview")).toEqual({
      title: "Couldn't load the preview.",
      body: null,
    })
  })

  it("reassures only balances, whose figures never change on a failed read", () => {
    expect(sectionLoadError("balances")).toEqual({
      title: "Couldn't load balances.",
      body: "Your balances are unchanged.",
    })
  })
})

describe("sectionState", () => {
  const retry = () => {}

  it("is ready with data even when the latest refetch failed", () => {
    expect(
      sectionState<string>({
        data: "rows",
        isPending: false,
        retry,
        retrying: false,
      })
    ).toEqual({ data: "rows", state: "ready" })
  })

  it("is loading only while the first read is pending", () => {
    expect(
      sectionState<string>({
        data: null,
        isPending: true,
        retry,
        retrying: true,
      })
    ).toEqual({ state: "loading" })
  })

  it("is failed with its retry once the read settled without data", () => {
    expect(
      sectionState<string>({
        data: null,
        isPending: false,
        retry,
        retrying: false,
      })
    ).toEqual({ retry, retrying: false, state: "failed" })
  })
})
