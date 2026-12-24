import { QueryClient } from "@tanstack/react-query"
import { afterEach, describe, expect, it, vi } from "vitest"

import {
  getGetV1MeQueryKey,
  type getV1MeResponseSuccess,
} from "~/generated/api/client"
import { successData } from "~/lib/api-response"
import type { CurrentPerson } from "~/lib/current-person"

import {
  refreshProfilePhoto,
  removeProfilePhoto,
  uploadProfilePhoto,
} from "./profile-photo"

const OLD_AVATAR = "/v1/avatars/0195df03-b401-7000-8000-00000000a001"
const NEW_AVATAR = "/v1/avatars/0195df03-b401-7000-8000-00000000a002"

const person = (avatarUrl: string): CurrentPerson => ({
  avatar_url: avatarUrl,
  default_currency: "USD",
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

const setup = () => {
  const queryClient = new QueryClient()
  queryClient.setQueryData(getGetV1MeQueryKey(), {
    data: person(OLD_AVATAR),
    headers: new Headers(),
    status: 200,
  })
  const revalidate = vi.fn(async () => {})
  return { queryClient, revalidate }
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe("uploadProfilePhoto", () => {
  it("uploads the file and reloads the profile", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(Response.json(person(NEW_AVATAR)))
    vi.stubGlobal("fetch", fetchMock)
    const { queryClient, revalidate } = setup()
    const file = new File(["png"], "photo.png", { type: "image/png" })

    const result = await uploadProfilePhoto(file, { queryClient, revalidate })

    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(fetchMock.mock.calls[0]?.[0]).toBe("/v1/me/avatar")
    expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({ method: "PUT" })
    const body = fetchMock.mock.calls[0]?.[1]?.body
    expect(body).toBeInstanceOf(FormData)
    expect((body as FormData).get("file")).toBe(file)
    expect(fetchMock.mock.calls[1]?.[0]).toBe("/v1/me")
    expect(result).toEqual({ person: person(NEW_AVATAR), refreshed: true })
    expect(cachedMe(queryClient)?.avatar_url).toBe(NEW_AVATAR)
    expect(revalidate).toHaveBeenCalledTimes(1)
  })

  it("keeps the previous photo and reports the server refusal", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        Response.json(
          { detail: "avatar must be a JPEG or PNG image" },
          { status: 422 }
        )
      )
    vi.stubGlobal("fetch", fetchMock)
    const { queryClient, revalidate } = setup()
    const file = new File(["gif"], "photo.gif", { type: "image/gif" })

    await expect(
      uploadProfilePhoto(file, { queryClient, revalidate })
    ).rejects.toThrow("avatar must be a JPEG or PNG image")

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(cachedMe(queryClient)?.avatar_url).toBe(OLD_AVATAR)
    expect(revalidate).not.toHaveBeenCalled()
  })

  it("reports a refresh failure separately after a saved upload", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(
        Response.json({ detail: "profile unavailable" }, { status: 503 })
      )
    vi.stubGlobal("fetch", fetchMock)
    const { queryClient, revalidate } = setup()
    const file = new File(["png"], "photo.png", { type: "image/png" })

    const result = await uploadProfilePhoto(file, { queryClient, revalidate })

    expect(result.refreshed).toBe(false)
    if (!result.refreshed) {
      expect(result.error).toMatchObject({ message: "profile unavailable" })
    }
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(cachedMe(queryClient)?.avatar_url).toBe(OLD_AVATAR)
    expect(revalidate).not.toHaveBeenCalled()
  })
})

describe("removeProfilePhoto", () => {
  it("clears the photo and reloads the profile", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(Response.json(person("")))
    vi.stubGlobal("fetch", fetchMock)
    const { queryClient, revalidate } = setup()

    const result = await removeProfilePhoto({ queryClient, revalidate })

    expect(fetchMock.mock.calls[0]?.[0]).toBe("/v1/me/avatar")
    expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({ method: "DELETE" })
    expect(fetchMock.mock.calls[1]?.[0]).toBe("/v1/me")
    expect(result).toEqual({ person: person(""), refreshed: true })
    expect(cachedMe(queryClient)?.avatar_url).toBe("")
    expect(revalidate).toHaveBeenCalledTimes(1)
  })

  it("keeps the previous photo when removal fails", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        Response.json({ detail: "Something failed" }, { status: 500 })
      )
    vi.stubGlobal("fetch", fetchMock)
    const { queryClient, revalidate } = setup()

    await expect(
      removeProfilePhoto({ queryClient, revalidate })
    ).rejects.toThrow("Something failed")

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(cachedMe(queryClient)?.avatar_url).toBe(OLD_AVATAR)
    expect(revalidate).not.toHaveBeenCalled()
  })

  it("reports a refresh failure separately after a saved removal", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(
        Response.json({ detail: "profile unavailable" }, { status: 503 })
      )
    vi.stubGlobal("fetch", fetchMock)
    const { queryClient, revalidate } = setup()

    const result = await removeProfilePhoto({ queryClient, revalidate })

    expect(result.refreshed).toBe(false)
    if (!result.refreshed) {
      expect(result.error).toMatchObject({ message: "profile unavailable" })
    }
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(cachedMe(queryClient)?.avatar_url).toBe(OLD_AVATAR)
    expect(revalidate).not.toHaveBeenCalled()
  })
})

describe("refreshProfilePhoto", () => {
  it("retries only the profile GET and updates both readers", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(Response.json(person(NEW_AVATAR)))
    vi.stubGlobal("fetch", fetchMock)
    const { queryClient, revalidate } = setup()

    const result = await refreshProfilePhoto({ queryClient, revalidate })

    expect(result).toEqual({ person: person(NEW_AVATAR), refreshed: true })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock).toHaveBeenCalledWith(
      "/v1/me",
      expect.objectContaining({ method: "GET" })
    )
    expect(cachedMe(queryClient)?.avatar_url).toBe(NEW_AVATAR)
    expect(revalidate).toHaveBeenCalledTimes(1)
  })

  it("keeps the cached photo when the retry GET also fails", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        Response.json({ detail: "still unavailable" }, { status: 503 })
      )
    vi.stubGlobal("fetch", fetchMock)
    const { queryClient, revalidate } = setup()

    const result = await refreshProfilePhoto({ queryClient, revalidate })

    expect(result.refreshed).toBe(false)
    if (!result.refreshed) {
      expect(result.error).toMatchObject({ message: "still unavailable" })
    }
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(cachedMe(queryClient)?.avatar_url).toBe(OLD_AVATAR)
    expect(revalidate).not.toHaveBeenCalled()
  })
})
