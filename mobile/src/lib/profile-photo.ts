import { validateAvatarFile } from "@chipin/core/avatar"

export type PickedProfilePhoto = {
  mimeType: string
  name: string
  sizeBytes: number
  uri: string
}

export type ProfilePhotoPickerAsset = {
  fileName?: string | null
  fileSize?: number | null
  mimeType?: string | null
  uri: string
}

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
    mimeType,
    name: fileName ? fileName : `profile-photo.${extension}`,
    sizeBytes: positiveSize(asset.fileSize) || positiveSize(diskSize),
    uri: asset.uri,
  }
}

export const profilePhotoIssue = (
  photo: Pick<PickedProfilePhoto, "mimeType" | "sizeBytes">
): string | null => validateAvatarFile(photo.mimeType, photo.sizeBytes)

export const showProfilePhoto = (
  sourceUri: string | undefined,
  failedUri: string | null
): boolean =>
  sourceUri !== undefined && sourceUri !== "" && sourceUri !== failedUri
