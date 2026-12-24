import { File, UploadType } from "expo-file-system"

import { ApiError } from "@/api/api-error"
import { getPutV1MeAvatarUrl } from "@/generated/api/client"
import { getSessionOrigin, getSessionToken } from "@/session/store"

import type { PickedProfilePhoto } from "./profile-photo"

const parseBody = (body: string): unknown => {
  try {
    return JSON.parse(body)
  } catch {
    return body
  }
}

const noServerError = () =>
  new ApiError({
    data: null,
    headers: new Headers(),
    status: 0,
    statusText: "No server selected. Connect to your server first.",
  })

// expo-file-system uploads the cropped photo natively; the generated multipart
// helper only types web Blobs.
export const uploadProfilePhoto = async (
  photo: PickedProfilePhoto
): Promise<void> => {
  const origin = getSessionOrigin()
  if (!origin) {
    throw noServerError()
  }

  const token = getSessionToken()
  const headers: Record<string, string> = { Accept: "application/json" }
  if (token) {
    headers.Authorization = `Bearer ${token}`
  }

  const result = await new File(photo.uri).upload(
    new URL(getPutV1MeAvatarUrl(), origin).toString(),
    {
      fieldName: "file",
      headers,
      httpMethod: "PUT",
      mimeType: photo.mimeType,
      // On iOS, expo-file-system 58 creates its default background session off
      // the main thread, which stops the app.
      sessionType: "foreground",
      uploadType: UploadType.MULTIPART,
    }
  )

  if (result.status < 200 || result.status >= 300) {
    throw new ApiError({
      data: parseBody(result.body),
      headers: new Headers(result.headers),
      status: result.status,
      statusText: "",
    })
  }
}
