import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  getSessionOrigin: vi.fn(),
  getSessionToken: vi.fn(),
  upload: vi.fn(),
}))

vi.mock("expo-file-system", () => ({
  File: class {
    constructor(readonly uri: string) {}
    upload(url: string, options: unknown) {
      return mocks.upload(this.uri, url, options)
    }
  },
  UploadType: { MULTIPART: 1 },
}))

vi.mock("@/generated/api/client", () => ({
  getPutV1MeAvatarUrl: () => "/v1/me/avatar",
}))

vi.mock("@/session/store", () => ({
  getSessionOrigin: mocks.getSessionOrigin,
  getSessionToken: mocks.getSessionToken,
}))

import { ApiError } from "@/api/api-error"
import { uploadProfilePhoto } from "./profile-photo-upload"

const photo = {
  height: 512,
  mimeType: "image/png",
  name: "me.png",
  sizeBytes: 2048,
  uri: "file:///pick/me.png",
  width: 512,
}

describe("uploadProfilePhoto", () => {
  beforeEach(() => {
    mocks.getSessionOrigin.mockReset()
    mocks.getSessionToken.mockReset()
    mocks.upload.mockReset()
  })

  it("puts the picked file to the avatars endpoint with the session", async () => {
    mocks.getSessionOrigin.mockReturnValue("https://chipin.example.test")
    mocks.getSessionToken.mockReturnValue("session-token")
    mocks.upload.mockResolvedValue({ body: "", headers: {}, status: 204 })

    await uploadProfilePhoto(photo)

    expect(mocks.upload).toHaveBeenCalledWith(
      "file:///pick/me.png",
      "https://chipin.example.test/v1/me/avatar",
      {
        fieldName: "file",
        headers: {
          Accept: "application/json",
          Authorization: "Bearer session-token",
        },
        httpMethod: "PUT",
        mimeType: "image/png",
        sessionType: "foreground",
        uploadType: 1,
      }
    )
  })

  it("throws the server's message when the photo is refused", async () => {
    mocks.getSessionOrigin.mockReturnValue("https://chipin.example.test")
    mocks.getSessionToken.mockReturnValue("session-token")
    mocks.upload.mockResolvedValue({
      body: JSON.stringify({ detail: "Choose a photo 5 MB or smaller." }),
      headers: {},
      status: 422,
    })

    const failure = uploadProfilePhoto(photo).catch((caught: unknown) => caught)

    expect(await failure).toBeInstanceOf(ApiError)
    expect(await failure).toMatchObject({
      message: "Choose a photo 5 MB or smaller.",
      status: 422,
    })
  })

  it("fails before uploading when no server is selected", async () => {
    mocks.getSessionOrigin.mockReturnValue(null)
    mocks.getSessionToken.mockReturnValue(null)

    await expect(uploadProfilePhoto(photo)).rejects.toMatchObject({
      message: "No server selected. Connect to your server first.",
      status: 0,
    })
    expect(mocks.upload).not.toHaveBeenCalled()
  })
})
