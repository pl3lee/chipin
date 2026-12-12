export type PushPermissionState = "denied" | "granted" | "undetermined"

export type PushPermission = {
  canAskAgain: boolean
  granted: boolean
  status: string
}

// Expo reports a permission that was never asked as denied on Android 13+, so
// whether the phone can still ask decides the state.
export const permissionState = (
  permission: PushPermission
): PushPermissionState => {
  if (permission.granted) {
    return "granted"
  }
  return permission.canAskAgain ? "undetermined" : "denied"
}
