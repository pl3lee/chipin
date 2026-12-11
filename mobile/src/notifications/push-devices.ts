import * as Notifications from "expo-notifications"
import * as SecureStore from "expo-secure-store"
import { Platform } from "react-native"

import {
  deleteV1MePushDevices,
  putV1MePushDevices,
} from "@/generated/api/client"
import { easProjectId } from "@/lib/runtime-config"

const PUSH_TOKEN_KEY = "chipin.pushToken"
const REMOVE_TIMEOUT_MS = 2000

type PushPlatform = "android" | "ios"

export type PushPermissionState = "denied" | "granted" | "undetermined"

const pushPlatform = (platform: string): PushPlatform | null => {
  if (platform === "ios" || platform === "android") {
    return platform
  }
  return null
}

const permissionState = (
  permission: Notifications.NotificationPermissionsStatus
): PushPermissionState => {
  if (permission.granted) {
    return "granted"
  }
  return permission.status === "undetermined" ? "undetermined" : "denied"
}

const log = (message: string, error: unknown): void => {
  console.warn(`[push] ${message}`, error)
}

// Android drops a push that names no channel, and from Android 13 the system
// asks for the permission only once the app has one.
const ensureAndroidChannel = async (): Promise<void> => {
  if (Platform.OS !== "android") {
    return
  }
  try {
    await Notifications.setNotificationChannelAsync("default", {
      importance: Notifications.AndroidImportance.DEFAULT,
      name: "Default",
    })
  } catch (error) {
    log("the notification channel could not be created", error)
  }
}

const rememberToken = async (token: string): Promise<void> => {
  try {
    await SecureStore.setItemAsync(PUSH_TOKEN_KEY, token)
  } catch (error) {
    log("the push token could not be stored", error)
  }
}

const readToken = async (): Promise<string | null> => {
  try {
    return await SecureStore.getItemAsync(PUSH_TOKEN_KEY)
  } catch (error) {
    log("the stored push token could not be read", error)
    return null
  }
}

const forgetToken = async (): Promise<void> => {
  try {
    await SecureStore.deleteItemAsync(PUSH_TOKEN_KEY)
  } catch (error) {
    log("the stored push token could not be cleared", error)
  }
}

export const registerPushDevice = async (): Promise<void> => {
  const platform = pushPlatform(Platform.OS)
  if (platform === null || easProjectId === null) {
    return
  }

  try {
    await ensureAndroidChannel()
    const { data } = await Notifications.getExpoPushTokenAsync({
      projectId: easProjectId,
    })
    await putV1MePushDevices({ platform, token: data })
    await rememberToken(data)
  } catch (error) {
    log("this phone could not register for pushes", error)
  }
}

export const registerPushDeviceIfPermitted = async (): Promise<void> => {
  try {
    const permission = permissionState(
      await Notifications.getPermissionsAsync()
    )
    if (permission === "granted") {
      await registerPushDevice()
    }
  } catch (error) {
    log("the notification permission could not be read", error)
  }
}

export const readPushPermission = async (): Promise<PushPermissionState> => {
  try {
    return permissionState(await Notifications.getPermissionsAsync())
  } catch (error) {
    log("the notification permission could not be read", error)
    return "granted"
  }
}

export const askPushPermission = async (): Promise<PushPermissionState> => {
  try {
    const current = await Notifications.getPermissionsAsync()
    if (current.status !== "undetermined") {
      return permissionState(current)
    }
    await ensureAndroidChannel()
    const asked = await Notifications.requestPermissionsAsync()
    if (asked.granted) {
      await registerPushDevice()
    }
    return permissionState(asked)
  } catch (error) {
    log("the notification permission could not be asked", error)
    return "undetermined"
  }
}

export const removePushDevice = async (): Promise<void> => {
  const token = await readToken()
  if (token === null) {
    return
  }

  try {
    await Promise.race([
      deleteV1MePushDevices({ token }),
      new Promise<void>((resolve) => {
        setTimeout(resolve, REMOVE_TIMEOUT_MS)
      }),
    ])
  } catch (error) {
    log("this phone could not be removed from pushes", error)
  } finally {
    await forgetToken()
  }
}
