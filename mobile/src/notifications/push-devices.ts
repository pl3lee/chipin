import Constants from "expo-constants"
import * as Notifications from "expo-notifications"
import * as SecureStore from "expo-secure-store"
import { Platform } from "react-native"

import {
  deleteV1MePushDevices,
  putV1MePushDevices,
} from "@/generated/api/client"

import { type PushPermissionState, shouldAskPermission } from "./permission"

const PUSH_TOKEN_KEY = "chipin.pushToken"
const REMOVE_TIMEOUT_MS = 2000

type PushPlatform = "android" | "ios"

const pushPlatform = (platform: string): PushPlatform | null => {
  if (platform === "ios" || platform === "android") {
    return platform
  }
  return null
}

const expoProjectId = (config: { extra?: unknown } | null): string | null => {
  const extra = config?.extra
  if (typeof extra !== "object" || extra === null) {
    return null
  }
  const eas = (extra as { eas?: unknown }).eas
  if (typeof eas !== "object" || eas === null) {
    return null
  }
  const projectId = (eas as { projectId?: unknown }).projectId
  return typeof projectId === "string" && projectId !== "" ? projectId : null
}

const permissionState = (
  permission: Notifications.NotificationPermissionsStatus
): PushPermissionState => {
  if (permission.granted) {
    return "granted"
  }
  return shouldAskPermission(permission.status) ? "undetermined" : "denied"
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

const forgetToken = async (): Promise<string | null> => {
  try {
    const token = await SecureStore.getItemAsync(PUSH_TOKEN_KEY)
    await SecureStore.deleteItemAsync(PUSH_TOKEN_KEY)
    return token
  } catch (error) {
    log("the stored push token could not be read", error)
    return null
  }
}

export const registerPushDevice = async (): Promise<void> => {
  const platform = pushPlatform(Platform.OS)
  const projectId = expoProjectId(Constants.expoConfig)
  if (platform === null || projectId === null) {
    return
  }

  try {
    await ensureAndroidChannel()
    const { data } = await Notifications.getExpoPushTokenAsync({ projectId })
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
    if (!shouldAskPermission(current.status)) {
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
  const token = await forgetToken()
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
  }
}
