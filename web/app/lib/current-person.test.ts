import { QueryClient } from "@tanstack/react-query"
import { afterEach, describe, expect, it, vi } from "vitest"

import {
  getGetV1MeQueryKey,
  type getV1MeResponseSuccess,
} from "~/generated/api/client"
import { successData } from "~/lib/api-response"

import { type CurrentPerson, updateCurrentPerson } from "./current-person"

const person = (defaultCurrency: string): CurrentPerson => ({
  avatar_url: "/people/me/avatar",
  default_currency: defaultCurrency,
  email: "dev@chipin.local",
  id: "person-1",
  is_deleted: false,
  is_placeholder: false,
  name: "Dev User",
  needs_onboarding: false,
})

const cachedMe = (queryClient: QueryClient) =>
  successData(
    queryClient.getQueryData<getV1MeResponseSuccess>(getGetV1MeQueryKey())?.data
  )

describe("updateCurrentPerson", () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("puts the saved person in the me query the expense editor reads", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(Response.json(person("EUR")))
    vi.stubGlobal("fetch", fetchMock)
    const queryClient = new QueryClient()
    queryClient.setQueryData(getGetV1MeQueryKey(), {
      data: person("USD"),
      headers: new Headers(),
      status: 200,
    })
    const revalidate = vi.fn(async () => {})

    await updateCurrentPerson(
      { default_currency: "EUR", name: "Dev User" },
      { queryClient, revalidate }
    )

    expect(fetchMock).toHaveBeenCalledWith(
      "/v1/me",
      expect.objectContaining({ method: "PATCH" })
    )
    expect(cachedMe(queryClient)?.default_currency).toBe("EUR")
    expect(revalidate).toHaveBeenCalledTimes(1)
  })

  it("keeps the new currency when a me GET in flight answers late", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>().mockResolvedValue(Response.json(person("EUR")))
    )
    const queryClient = new QueryClient()
    queryClient.setQueryData(getGetV1MeQueryKey(), {
      data: person("USD"),
      headers: new Headers(),
      status: 200,
    })

    let answerGet: () => void = () => {}
    let getStarted: () => void = () => {}
    const started = new Promise<void>((resolve) => {
      getStarted = resolve
    })
    void queryClient
      .query({
        queryFn: () => {
          getStarted()
          return new Promise<getV1MeResponseSuccess>((resolve) => {
            answerGet = () =>
              resolve({
                data: person("USD"),
                headers: new Headers(),
                status: 200,
              })
          })
        },
        queryKey: getGetV1MeQueryKey(),
      })
      .catch(() => {})

    await started
    await updateCurrentPerson(
      { default_currency: "EUR" },
      { queryClient, revalidate: async () => {} }
    )
    answerGet()
    await vi.waitFor(() =>
      expect(queryClient.getQueryState(getGetV1MeQueryKey())?.fetchStatus).toBe(
        "idle"
      )
    )

    expect(cachedMe(queryClient)?.default_currency).toBe("EUR")
  })

  it("refreshes both readers only after the API accepted the update", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      Response.json(
        { key: "invalid_currency", detail: "bad currency" },
        {
          status: 422,
        }
      )
    )
    vi.stubGlobal("fetch", fetchMock)
    const queryClient = new QueryClient()
    queryClient.setQueryData(getGetV1MeQueryKey(), {
      data: person("USD"),
      headers: new Headers(),
      status: 200,
    })
    const revalidate = vi.fn(async () => {})

    await expect(
      updateCurrentPerson(
        { default_currency: "EURO" },
        { queryClient, revalidate }
      )
    ).rejects.toThrow("bad currency")

    expect(cachedMe(queryClient)?.default_currency).toBe("USD")
    expect(revalidate).not.toHaveBeenCalled()
  })
})
