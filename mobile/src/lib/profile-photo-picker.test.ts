import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  launch: vi.fn(),
  requestPermission: vi.fn(),
  size: 2048,
}))

vi.mock("expo-image-picker", () => ({
  launchImageLibraryAsync: mocks.launch,
  requestMediaLibraryPermissionsAsync: mocks.requestPermission,
}))

vi.mock("expo-file-system", () => ({
  File: class {
    readonly size = mocks.size
    constructor(readonly uri: string) {}
  },
}))

import { pickProfilePhoto } from "./profile-photo-picker"

const PHOTO_LIBRARY_DENIED =
  "ChipIn needs access to your photos to change your profile photo."

describe("pickProfilePhoto", () => {
  beforeEach(() => {
    mocks.launch.mockReset()
    mocks.requestPermission.mockReset()
    mocks.size = 2048
  })

  it("asks for photos and crops the choice square", async () => {
    mocks.requestPermission.mockResolvedValue({ granted: true })
    mocks.launch.mockResolvedValue({
      assets: [
        {
          fileName: "me.png",
          mimeType: "image/png",
          uri: "file:///pick/me.png",
        },
      ],
      canceled: false,
    })

    await expect(pickProfilePhoto()).resolves.toEqual({
      photo: {
        mimeType: "image/png",
        name: "me.png",
        sizeBytes: 2048,
        uri: "file:///pick/me.png",
      },
      status: "picked",
    })
    expect(mocks.launch).toHaveBeenCalledWith({
      allowsEditing: true,
      aspect: [1, 1],
      mediaTypes: ["images"],
      quality: 0.8,
    })
  })

  it("stops when photo access is refused", async () => {
    mocks.requestPermission.mockResolvedValue({ granted: false })

    await expect(pickProfilePhoto()).resolves.toEqual({
      message: PHOTO_LIBRARY_DENIED,
      status: "error",
    })
    expect(mocks.launch).not.toHaveBeenCalled()
  })

  it("leaves everything unchanged when the person cancels", async () => {
    mocks.requestPermission.mockResolvedValue({ granted: true })
    mocks.launch.mockResolvedValue({ assets: null, canceled: true })

    await expect(pickProfilePhoto()).resolves.toEqual({ status: "canceled" })
  })

  it("reports an invalid pick without uploading it", async () => {
    mocks.requestPermission.mockResolvedValue({ granted: true })
    mocks.launch.mockResolvedValue({
      assets: [
        {
          fileName: "me.gif",
          fileSize: 2048,
          mimeType: "image/gif",
          uri: "file:///pick/me.gif",
        },
      ],
      canceled: false,
    })

    await expect(pickProfilePhoto()).resolves.toEqual({
      message: "Choose a JPEG or PNG photo.",
      status: "error",
    })
  })

  it("turns a picker failure into a message", async () => {
    mocks.requestPermission.mockResolvedValue({ granted: true })
    mocks.launch.mockRejectedValue(new Error("picker unavailable"))

    await expect(pickProfilePhoto()).resolves.toEqual({
      message: "Could not open your photos. Try again.",
      status: "error",
    })
  })
})
