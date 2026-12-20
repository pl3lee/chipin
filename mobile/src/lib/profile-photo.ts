import { MAX_AVATAR_PIXELS, validateAvatarFile } from "@chipin/core/avatar"

export type PickedProfilePhoto = {
  height: number
  mimeType: string
  name: string
  sizeBytes: number
  uri: string
  width: number
}

export type ProfilePhotoPickerAsset = {
  fileName?: string | null
  fileSize?: number | null
  height?: number | null
  mimeType?: string | null
  uri: string
  width?: number | null
}

export type ProfilePhotoChange = "removed" | "updated"

const MAX_AVATAR_MEGAPIXELS = MAX_AVATAR_PIXELS / 1_000_000

const positiveSize = (value: number | null | undefined): number => {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    return 0
  }
  return value
}

export const profilePhotoFromAsset = (
  asset: ProfilePhotoPickerAsset,
  diskSize?: number | null
): PickedProfilePhoto => {
  const mimeType = asset.mimeType?.trim().toLowerCase() || "image/jpeg"
  const extension = mimeType === "image/png" ? "png" : "jpg"
  const fileName = asset.fileName?.trim()
  return {
    height: positiveSize(asset.height),
    mimeType,
    name: fileName ? fileName : `profile-photo.${extension}`,
    sizeBytes: positiveSize(asset.fileSize) || positiveSize(diskSize),
    uri: asset.uri,
    width: positiveSize(asset.width),
  }
}

export const profilePhotoIssue = (
  photo: Pick<PickedProfilePhoto, "height" | "mimeType" | "sizeBytes" | "width">
): string | null => {
  const fileIssue = validateAvatarFile(photo.mimeType, photo.sizeBytes)
  if (fileIssue) {
    return fileIssue
  }
  if (photo.width * photo.height > MAX_AVATAR_PIXELS) {
    return `Choose a photo ${MAX_AVATAR_MEGAPIXELS} megapixels or smaller.`
  }
  return null
}

export const profilePhotoSavedMessage = (change: ProfilePhotoChange): string =>
  change === "updated" ? "Photo updated." : "Photo removed."

export const profilePhotoRefreshMessage = (
  change: ProfilePhotoChange
): string =>
  change === "updated"
    ? "Your photo was saved, but your profile could not refresh."
    : "Your photo was removed, but your profile could not refresh."

export const showProfilePhoto = (
  sourceUri: string | undefined,
  failedUri: string | null
): boolean =>
  sourceUri !== undefined && sourceUri !== "" && sourceUri !== failedUri
