import { describe, expect, it } from "vitest"

import {
  profilePhotoFromAsset,
  profilePhotoIssue,
  showProfilePhoto,
} from "./profile-photo"

describe("profilePhotoFromAsset", () => {
  it("keeps the picked file name, type and size", () => {
    expect(
      profilePhotoFromAsset({
        fileName: "me.PNG",
        fileSize: 2048,
        mimeType: "IMAGE/PNG ",
        uri: "file:///pick/me.png",
      })
    ).toEqual({
      mimeType: "image/png",
      name: "me.PNG",
      sizeBytes: 2048,
      uri: "file:///pick/me.png",
    })
  })

  it("defaults missing picker fields to a JPEG profile photo", () => {
    expect(
      profilePhotoFromAsset({ mimeType: null, uri: "file:///pick/photo" }, 4096)
    ).toEqual({
      mimeType: "image/jpeg",
      name: "profile-photo.jpg",
      sizeBytes: 4096,
      uri: "file:///pick/photo",
    })
  })

  it("uses the on-disk size when the picker reports none or zero", () => {
    expect(
      profilePhotoFromAsset(
        { fileSize: 0, mimeType: "image/png", uri: "file:///pick/a.png" },
        900
      )
    ).toEqual({
      mimeType: "image/png",
      name: "profile-photo.png",
      sizeBytes: 900,
      uri: "file:///pick/a.png",
    })
    expect(
      profilePhotoFromAsset({ uri: "file:///pick/a" }, undefined).sizeBytes
    ).toBe(0)
  })
})

describe("profilePhotoIssue", () => {
  it("accepts a JPEG or PNG at the shared size cap", () => {
    expect(
      profilePhotoIssue({ mimeType: "image/jpeg", sizeBytes: 1 })
    ).toBeNull()
    expect(
      profilePhotoIssue({
        mimeType: "image/png",
        sizeBytes: 5 * 1024 * 1024,
      })
    ).toBeNull()
  })

  it("rejects other types, empty files and oversized images", () => {
    expect(profilePhotoIssue({ mimeType: "image/webp", sizeBytes: 100 })).toBe(
      "Choose a JPEG or PNG photo."
    )
    expect(profilePhotoIssue({ mimeType: "image/jpeg", sizeBytes: 0 })).toBe(
      "Choose a photo to upload."
    )
    expect(
      profilePhotoIssue({
        mimeType: "image/png",
        sizeBytes: 5 * 1024 * 1024 + 1,
      })
    ).toBe("Choose a photo 5 MB or smaller.")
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
