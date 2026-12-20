import { QueryClient } from "@tanstack/react-query"
import { describe, expect, it, vi } from "vitest"

vi.mock("@/generated/api/client", () => ({
  getGetV1MeQueryKey: () => ["/v1/me"],
}))

import {
  refreshProfileAfterPhoto,
  retryProfilePhotoRefresh,
} from "./profile-photo-refresh"

const KEY = ["/v1/me"]

const meResponse = (avatarUrl: string) => ({
  data: { avatar_url: avatarUrl },
  headers: new Headers(),
  status: 200,
})

const setup = async (responses: Array<() => unknown>) => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  let index = 0
  const queryFn = vi.fn(async () => {
    const response = responses[Math.min(index, responses.length - 1)]
    index += 1
    if (!response) {
      throw new Error("missing response")
    }
    return response()
  })
  await queryClient.fetchQuery({ queryFn, queryKey: KEY })
  return { queryClient, queryFn }
}

describe("refreshProfileAfterPhoto", () => {
  it("reloads the cached profile and keeps the new photo", async () => {
    const { queryClient, queryFn } = await setup([
      () => meResponse(""),
      () => meResponse("/v1/avatars/new"),
    ])

    await refreshProfileAfterPhoto(queryClient)

    expect(queryFn).toHaveBeenCalledTimes(2)
    expect(queryClient.getQueryData(KEY)).toEqual(meResponse("/v1/avatars/new"))
  })

  it("rejects when the profile reload fails", async () => {
    const { queryClient, queryFn } = await setup([
      () => meResponse(""),
      () => {
        throw new Error("profile unavailable")
      },
    ])

    await expect(refreshProfileAfterPhoto(queryClient)).rejects.toThrow(
      "profile unavailable"
    )
    expect(queryFn).toHaveBeenCalledTimes(2)
  })

  it("retries only the profile GET after a saved change", async () => {
    const { queryClient, queryFn } = await setup([
      () => meResponse(""),
      () => {
        throw new Error("profile unavailable")
      },
      () => meResponse("/v1/avatars/new"),
    ])

    await expect(refreshProfileAfterPhoto(queryClient)).rejects.toThrow(
      "profile unavailable"
    )
    await retryProfilePhotoRefresh(queryClient)

    expect(queryFn).toHaveBeenCalledTimes(3)
    expect(queryClient.getQueryData(KEY)).toEqual(meResponse("/v1/avatars/new"))
  })
})
