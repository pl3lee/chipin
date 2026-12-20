import { MAX_AVATAR_PIXELS } from "@chipin/core/avatar"
import { describe, expect, it } from "vitest"

import {
  profilePhotoFromAsset,
  profilePhotoIssue,
  profilePhotoRefreshMessage,
  profilePhotoSavedMessage,
  showProfilePhoto,
} from "./profile-photo"

describe("profilePhotoFromAsset", () => {
  it("keeps the picked file name, type, size and cropped dimensions", () => {
    expect(
      profilePhotoFromAsset({
        fileName: "me.PNG",
        fileSize: 2048,
        height: 900,
        mimeType: "IMAGE/PNG ",
        uri: "file:///pick/me.png",
        width: 1200,
      })
    ).toEqual({
      height: 900,
      mimeType: "image/png",
      name: "me.PNG",
      sizeBytes: 2048,
      uri: "file:///pick/me.png",
      width: 1200,
    })
  })

  it("defaults missing picker fields to a JPEG profile photo", () => {
    expect(
      profilePhotoFromAsset({ mimeType: null, uri: "file:///pick/photo" }, 4096)
    ).toEqual({
      height: 0,
      mimeType: "image/jpeg",
      name: "profile-photo.jpg",
      sizeBytes: 4096,
      uri: "file:///pick/photo",
      width: 0,
    })
  })

  it("uses the on-disk size when the picker reports none or zero", () => {
    expect(
      profilePhotoFromAsset(
        {
          fileSize: 0,
          height: 800,
          mimeType: "image/png",
          uri: "file:///pick/a.png",
          width: 600,
        },
        900
      )
    ).toEqual({
      height: 800,
      mimeType: "image/png",
      name: "profile-photo.png",
      sizeBytes: 900,
      uri: "file:///pick/a.png",
      width: 600,
    })
    expect(
      profilePhotoFromAsset({ uri: "file:///pick/a" }, undefined).sizeBytes
    ).toBe(0)
  })
})

describe("profilePhotoIssue", () => {
  it("accepts a JPEG or PNG at the shared size and pixel caps", () => {
    expect(
      profilePhotoIssue({
        height: 100,
        mimeType: "image/jpeg",
        sizeBytes: 1,
        width: 100,
      })
    ).toBeNull()
    expect(
      profilePhotoIssue({
        height: 4000,
        mimeType: "image/png",
        sizeBytes: 5 * 1024 * 1024,
        width: 4000,
      })
    ).toBeNull()
  })

  it("rejects other types, empty files and oversized images", () => {
    expect(
      profilePhotoIssue({
        height: 100,
        mimeType: "image/webp",
        sizeBytes: 100,
        width: 100,
      })
    ).toBe("Choose a JPEG or PNG photo.")
    expect(
      profilePhotoIssue({
        height: 100,
        mimeType: "image/jpeg",
        sizeBytes: 0,
        width: 100,
      })
    ).toBe("Choose a photo to upload.")
    expect(
      profilePhotoIssue({
        height: 100,
        mimeType: "image/png",
        sizeBytes: 5 * 1024 * 1024 + 1,
        width: 100,
      })
    ).toBe("Choose a photo 5 MB or smaller.")
  })

  it("rejects a cropped photo above the shared pixel cap even when small", () => {
    expect(MAX_AVATAR_PIXELS).toBe(16_000_000)
    expect(
      profilePhotoIssue({
        height: 4001,
        mimeType: "image/jpeg",
        sizeBytes: 2048,
        width: 4000,
      })
    ).toBe("Choose a photo 16 megapixels or smaller.")
    expect(
      profilePhotoIssue({
        height: 5000,
        mimeType: "image/png",
        sizeBytes: 2048,
        width: 5000,
      })
    ).toBe("Choose a photo 16 megapixels or smaller.")
  })
})

describe("profilePhoto messages", () => {
  it("names each saved change and its separate refresh failure", () => {
    expect(profilePhotoSavedMessage("updated")).toBe("Photo updated.")
    expect(profilePhotoSavedMessage("removed")).toBe("Photo removed.")
    expect(profilePhotoRefreshMessage("updated")).toBe(
      "Your photo was saved, but your profile could not refresh."
    )
    expect(profilePhotoRefreshMessage("removed")).toBe(
      "Your photo was removed, but your profile could not refresh."
    )
  })
})

describe("showProfilePhoto", () => {
  it("shows initials when there is no photo or it failed to load", () => {
    expect(showProfilePhoto(undefined, null)).toBe(false)
    expect(
      showProfilePhoto(
        "https://chipin.test/v1/avatars/a",
        "https://chipin.test/v1/avatars/a"
      )
    ).toBe(false)
  })

  it("shows a new photo after an earlier one failed to load", () => {
    expect(showProfilePhoto("https://chipin.test/v1/avatars/b", null)).toBe(
      true
    )
    expect(
      showProfilePhoto(
        "https://chipin.test/v1/avatars/b",
        "https://chipin.test/v1/avatars/a"
      )
    ).toBe(true)
  })
})
