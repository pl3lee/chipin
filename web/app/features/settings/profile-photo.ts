import { deleteV1MeAvatar, putV1MeAvatar } from "~/generated/api/client"
import {
  type CurrentPerson,
  type CurrentPersonRefresh,
  reloadCurrentPerson,
} from "~/lib/current-person"

export type ProfilePhotoResult =
  | { refreshed: true; person: CurrentPerson }
  | { refreshed: false; error: unknown }

const reloadProfile = async (
  refresh: CurrentPersonRefresh
): Promise<ProfilePhotoResult> => {
  try {
    return { person: await reloadCurrentPerson(refresh), refreshed: true }
  } catch (error) {
    return { error, refreshed: false }
  }
}

export const uploadProfilePhoto = async (
  file: File,
  refresh: CurrentPersonRefresh
): Promise<ProfilePhotoResult> => {
  await putV1MeAvatar({ file })
  return reloadProfile(refresh)
}

export const removeProfilePhoto = async (
  refresh: CurrentPersonRefresh
): Promise<ProfilePhotoResult> => {
  await deleteV1MeAvatar()
  return reloadProfile(refresh)
}

export const refreshProfilePhoto = (
  refresh: CurrentPersonRefresh
): Promise<ProfilePhotoResult> => reloadProfile(refresh)
