import { File } from "expo-file-system"
import * as ImagePicker from "expo-image-picker"

import { describeError } from "@/lib/errors"

import {
  type PickedProfilePhoto,
  profilePhotoFromAsset,
  profilePhotoIssue,
} from "./profile-photo"

const PHOTO_LIBRARY_DENIED =
  "ChipIn needs access to your photos to change your profile photo."

export type ProfilePhotoPick =
  | { status: "canceled" }
  | { message: string; status: "error" }
  | { photo: PickedProfilePhoto; status: "picked" }

export const pickProfilePhoto = async (): Promise<ProfilePhotoPick> => {
  try {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync()
    if (!permission.granted) {
      return { message: PHOTO_LIBRARY_DENIED, status: "error" }
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      allowsEditing: true,
      aspect: [1, 1],
      mediaTypes: ["images"],
      quality: 0.8,
    })
    if (result.canceled) {
      return { status: "canceled" }
    }
    const asset = result.assets?.[0]
    if (!asset) {
      return { status: "canceled" }
    }

    const photo = profilePhotoFromAsset(asset, new File(asset.uri).size)
    const message = profilePhotoIssue(photo)
    if (message) {
      return { message, status: "error" }
    }
    return { photo, status: "picked" }
  } catch (caught) {
    return {
      message: describeError(caught, "Could not open your photos. Try again."),
      status: "error",
    }
  }
}
