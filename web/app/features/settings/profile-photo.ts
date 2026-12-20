import { deleteV1MeAvatar, putV1MeAvatar } from "~/generated/api/client"
import {
  type CurrentPerson,
  type CurrentPersonRefresh,
  reloadCurrentPerson,
} from "~/lib/current-person"

export const uploadProfilePhoto = async (
  file: File,
  refresh: CurrentPersonRefresh
): Promise<CurrentPerson> => {
  await putV1MeAvatar({ file })
  return reloadCurrentPerson(refresh)
}

export const removeProfilePhoto = async (
  refresh: CurrentPersonRefresh
): Promise<CurrentPerson> => {
  await deleteV1MeAvatar()
  return reloadCurrentPerson(refresh)
}
